/**
 * AIR-DML Parser
 *
 * Recursive descent parser for AIR-DML syntax.
 * Produces an AST from a token stream.
 */

import type { Token, SourcePosition } from './tokens.js';
import { TokenType, isKeywordType } from './tokens.js';
import type {
  ProgramNode,
  ProjectNode,
  ProjectSettings,
  TableNode,
  TableSettings,
  ColumnNode,
  ColumnConstraints,
  RefNode,
  RefEndpoint,
  RefSettings,
  AreaNode,
  AreaSettings,
  IndexNode,
  IndexSettings,
  LineageNode,
  LineageFlowEdgeNode,
  LineageProcessNode,
  LineageJoinNode,
  LineageJoinKindNode,
  LineageColumnNode,
  LineageSourceNode,
  LineageTransformNode,
} from './ast.js';

const LINEAGE_JOIN_KINDS: readonly LineageJoinKindNode[] = [
  'inner',
  'left',
  'right',
  'full',
  'cross',
];

const LINEAGE_TRANSFORMS: readonly LineageTransformNode[] = [
  'aggregate',
  'cast',
  'calc',
  'function',
  'case',
  'coalesce',
  'constant',
];

/** Symbols that are only valid inside a Lineage block (T-002). */
const LINEAGE_ONLY_SYMBOLS: ReadonlySet<TokenType> = new Set([
  TokenType.ARROW_LEFT,
  TokenType.ARROW_RIGHT,
  TokenType.EQUALS,
]);

/**
 * Parse error with position information
 */
export class ParseError extends Error {
  constructor(
    message: string,
    public readonly position: SourcePosition,
    public readonly code: string
  ) {
    super(`[${position.line}:${position.column}] ${message}`);
    this.name = 'ParseError';
  }
}

/**
 * AIR-DML Parser
 */
export class Parser {
  private tokens: Token[];
  private pos: number = 0;
  private errors: ParseError[] = [];
  private pendingComments: string[] = [];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  /**
   * Parse tokens and return AST with any errors
   */
  parse(): { ast: ProgramNode; errors: ParseError[] } {
    this.pos = 0;
    this.errors = [];
    this.pendingComments = [];

    const ast = this.parseProgram();
    return { ast, errors: this.errors };
  }

  // ============================================
  // Program (top-level)
  // ============================================

  private parseProgram(): ProgramNode {
    const start = this.currentPosition();
    let project: ProjectNode | undefined;
    const tables: TableNode[] = [];
    const refs: RefNode[] = [];
    const areas: AreaNode[] = [];
    const lineages: LineageNode[] = [];

    while (!this.isAtEnd()) {
      // Collect comments
      this.collectComments();

      if (this.isAtEnd()) break;

      const blockStart = this.pos;
      let inLineage = false;

      try {
        // Consume pending comments before parsing each top-level element
        const leadingComments = this.consumePendingComments();

        if (this.check(TokenType.PROJECT)) {
          const parsed = this.parseProject();
          if (this.acceptNonLineageBlock(blockStart)) {
            project = parsed;
            if (leadingComments.length > 0) {
              project.leadingComments = leadingComments;
            }
          }
        } else if (this.check(TokenType.TABLE)) {
          const table = this.parseTable();
          if (leadingComments.length > 0) {
            table.leadingComments = leadingComments;
          }
          if (this.acceptNonLineageBlock(blockStart)) {
            tables.push(table);
          }
        } else if (this.check(TokenType.REF)) {
          const ref = this.parseRef();
          if (leadingComments.length > 0) {
            ref.leadingComments = leadingComments;
          }
          if (this.acceptNonLineageBlock(blockStart)) {
            refs.push(ref);
          }
        } else if (this.check(TokenType.AREA)) {
          const area = this.parseArea();
          if (leadingComments.length > 0) {
            area.leadingComments = leadingComments;
          }
          if (this.acceptNonLineageBlock(blockStart)) {
            areas.push(area);
          }
        } else if (this.isLineageStart()) {
          inLineage = true;
          const lineage = this.parseLineage();
          if (leadingComments.length > 0) {
            lineage.leadingComments = leadingComments;
          }
          lineages.push(lineage);
        } else if (this.check(TokenType.EOF)) {
          break;
        } else {
          // Unknown token - skip and report error
          const token = this.peek();
          this.error(
            `予期しないトークンです: '${token.value}'`,
            'UNEXPECTED_TOKEN'
          );
          this.advance();
        }
      } catch (e) {
        // Recover from errors by skipping to next sync point
        if (e instanceof ParseError) {
          this.errors.push(e);
          if (inLineage) {
            // A Lineage block nests `{}`; skip the whole block so that parsing
            // does not resume in the middle of it.
            this.skipBlockFrom(blockStart);
          } else {
            this.synchronize();
          }
        } else {
          throw e;
        }
      }
    }

    return {
      kind: 'Program',
      range: { start, end: this.currentPosition() },
      project,
      lineages,
      tables,
      refs,
      areas,
    };
  }

  // ============================================
  // Project
  // ============================================

  private parseProject(): ProjectNode {
    const start = this.currentPosition();
    this.expect(TokenType.PROJECT);

    const name = this.parseNameOrString();
    const settings = this.parseProjectBody();

    return {
      kind: 'Project',
      range: { start, end: this.currentPosition() },
      name,
      settings,
    };
  }

  private parseProjectBody(): ProjectSettings {
    const settings: ProjectSettings = {};

    if (!this.check(TokenType.LBRACE)) {
      return settings;
    }

    this.advance(); // {

    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      this.collectComments();
      if (this.check(TokenType.RBRACE)) break;

      if (this.check(TokenType.DATABASE_TYPE)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.databaseType = this.parseStringValue();
      } else if (this.check(TokenType.NOTE)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.note = this.parseStringValue();
      } else {
        // Skip unknown settings
        this.advance();
      }
    }

    this.expect(TokenType.RBRACE);
    return settings;
  }

  // ============================================
  // Table
  // ============================================

  private parseTable(): TableNode {
    const start = this.currentPosition();
    this.expect(TokenType.TABLE);

    const name = this.parseIdentifier();
    const settings = this.parseTableSettings();
    const { columns, indexes, note } = this.parseTableBody();

    return {
      kind: 'Table',
      range: { start, end: this.currentPosition() },
      name,
      columns,
      indexes: indexes.length > 0 ? indexes : undefined,
      settings,
      note,
    };
  }

  private parseTableSettings(): TableSettings {
    const settings: TableSettings = {};

    if (!this.check(TokenType.LBRACKET)) {
      return settings;
    }

    this.advance(); // [

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      if (this.check(TokenType.ALIAS)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.alias = this.parseStringValue();
      } else if (this.check(TokenType.POS_X)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.posX = this.parseNumberValue();
      } else if (this.check(TokenType.POS_Y)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.posY = this.parseNumberValue();
      } else if (this.check(TokenType.COLOR)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.color = this.parseStringValue();
      } else if (this.check(TokenType.COMMA)) {
        this.advance();
      } else {
        // Skip unknown attributes
        this.advance();
      }
    }

    this.expect(TokenType.RBRACKET);
    return settings;
  }

  private parseTableBody(): {
    columns: ColumnNode[];
    indexes: IndexNode[];
    note?: string;
  } {
    const columns: ColumnNode[] = [];
    const indexes: IndexNode[] = [];
    let note: string | undefined;

    this.expect(TokenType.LBRACE);

    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      this.collectComments();
      if (this.check(TokenType.RBRACE)) break;

      // Check for top-level keywords that indicate we've hit a new definition.
      // BUT: keywords like 'project', 'table', 'ref', 'area' can also be column
      // names. Only treat as an unclosed table when the keyword unambiguously
      // begins a new top-level definition (e.g. `Table valid {`), which can
      // never occur inside a column definition.
      if (
        (this.isTopLevelKeyword() && this.startsNewTopLevelDefinition()) ||
        this.isLineageStart()
      ) {
        this.error(
          'テーブル定義が閉じられていません。"}" が必要です',
          'UNCLOSED_TABLE'
        );
        break;
      }

      if (this.check(TokenType.INDEXES)) {
        const parsedIndexes = this.parseIndexes();
        indexes.push(...parsedIndexes);
      } else if (this.check(TokenType.NOTE)) {
        note = this.parseInlineNote();
      } else if (this.isColumnIdentifier()) {
        const leadingComments = this.consumePendingComments();
        const column = this.parseColumn();
        if (leadingComments.length > 0) {
          column.leadingComments = leadingComments;
        }
        columns.push(column);
      } else {
        // Skip unknown content
        this.advance();
      }
    }

    // Only consume RBRACE if present
    if (this.check(TokenType.RBRACE)) {
      this.advance();
    }
    return { columns, indexes, note };
  }

  private isTopLevelKeyword(): boolean {
    const type = this.peek().type;
    return (
      type === TokenType.PROJECT ||
      type === TokenType.TABLE ||
      type === TokenType.REF ||
      type === TokenType.AREA
    );
  }

  /**
   * Heuristic for error recovery: does the current top-level keyword begin a
   * NEW top-level definition (Table/Area/Project/Ref) rather than name a column?
   *
   * A column may legitimately be named with a keyword (e.g. `project text
   * [not null]`), so we only treat it as a new definition for patterns that can
   * never appear in a column definition:
   *   - `Ref:` introducer form
   *   - `<Keyword> {`        (block opens immediately)
   *   - `<Keyword> <name> {` (named block; `{` after a name is never a column)
   * This lets `parseTableBody` detect an unclosed table instead of silently
   * swallowing the following definition.
   */
  private startsNewTopLevelDefinition(): boolean {
    const type = this.peek().type;
    const next = this.peekNext();
    if (!next) return false;

    // `Ref: a.b > c.d`
    if (type === TokenType.REF && next.type === TokenType.COLON) {
      return true;
    }

    // `<Keyword> {`
    if (next.type === TokenType.LBRACE) {
      return true;
    }

    // `<Keyword> <name> {`
    if (
      (next.type === TokenType.IDENTIFIER || next.type === TokenType.STRING) &&
      this.peekAt(2)?.type === TokenType.LBRACE
    ) {
      return true;
    }

    return false;
  }

  private isColumnIdentifier(): boolean {
    const token = this.peek();
    // Identifiers and strings can be column names
    // But top-level keywords cannot
    if (token.type === TokenType.IDENTIFIER || token.type === TokenType.STRING) {
      return true;
    }
    // Any keyword can be a column name (e.g., 'project', 'table', 'note', 'pk', etc.)
    if (this.isKeyword(token.type)) {
      return true;
    }
    return false;
  }

  // ============================================
  // Column
  // ============================================

  private parseColumn(): ColumnNode {
    const start = this.currentPosition();

    // Column name
    const name = this.parseIdentifier();

    // Type
    const { type, typeParams } = this.parseColumnType();

    // Constraints [...]
    const constraints = this.parseColumnConstraints();

    return {
      kind: 'Column',
      range: { start, end: this.currentPosition() },
      name,
      type,
      typeParams,
      constraints,
    };
  }

  private parseColumnType(): { type: string; typeParams?: string } {
    const type = this.parseIdentifier();

    // Type parameters (n) or (m,n)
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      let params = '';
      while (!this.check(TokenType.RPAREN) && !this.isAtEnd()) {
        const token = this.advance();
        params += token.value;
      }
      this.expect(TokenType.RPAREN);
      return { type, typeParams: params };
    }

    return { type };
  }

  private parseColumnConstraints(): ColumnConstraints {
    const constraints: ColumnConstraints = {};

    if (!this.check(TokenType.LBRACKET)) {
      return constraints;
    }

    this.advance(); // [

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      if (this.check(TokenType.PK)) {
        this.advance();
        constraints.pk = true;
      } else if (this.check(TokenType.FK)) {
        this.advance();
        constraints.fk = true;
      } else if (this.check(TokenType.UNIQUE)) {
        this.advance();
        constraints.unique = true;
      } else if (this.check(TokenType.NOT)) {
        this.advance();
        if (this.check(TokenType.NULL)) {
          this.advance();
        }
        constraints.notNull = true;
      } else if (this.check(TokenType.NULL)) {
        // Just "null" without "not" - skip
        this.advance();
      } else if (this.check(TokenType.INCREMENT)) {
        this.advance();
        constraints.increment = true;
      } else if (this.check(TokenType.HIDDEN)) {
        this.advance();
        constraints.hidden = true;
      } else if (this.check(TokenType.OBSOLETE)) {
        this.advance();
        constraints.obsolete = true;
      } else if (this.check(TokenType.ALIAS)) {
        this.advance();
        this.expect(TokenType.COLON);
        constraints.alias = this.parseStringValue();
      } else if (this.check(TokenType.NOTE)) {
        this.advance();
        this.expect(TokenType.COLON);
        constraints.note = this.parseStringValue();
      } else if (this.check(TokenType.VALUES)) {
        this.advance();
        this.expect(TokenType.COLON);
        constraints.values = this.parseStringValue();
      } else if (this.check(TokenType.DEFAULT)) {
        this.advance();
        this.expect(TokenType.COLON);
        constraints.defaultValue = this.parseStringValue();
      } else if (this.check(TokenType.COMMA)) {
        this.advance();
      } else {
        // Skip unknown constraints
        this.advance();
      }
    }

    this.expect(TokenType.RBRACKET);
    return constraints;
  }

  // ============================================
  // Reference
  // ============================================

  private parseRef(): RefNode {
    const start = this.currentPosition();
    this.expect(TokenType.REF);

    // Optional name: Ref name: ...
    let name: string | undefined;
    if (this.check(TokenType.IDENTIFIER) && this.peekNext()?.type === TokenType.COLON) {
      name = this.parseIdentifier();
    }

    this.expect(TokenType.COLON);

    const from = this.parseRefEndpoint();
    const relationType = this.parseRelationType();
    const to = this.parseRefEndpoint();
    const settings = this.parseRefSettings();

    return {
      kind: 'Ref',
      range: { start, end: this.currentPosition() },
      name,
      from,
      to,
      relationType,
      settings,
    };
  }

  private parseRefEndpoint(): RefEndpoint {
    const table = this.parseIdentifier();
    this.expect(TokenType.DOT);
    const column = this.parseIdentifier();
    return { table, column };
  }

  private parseRelationType(): '>' | '<' | '-' | '<>' | '~' {
    if (this.check(TokenType.REF_GT)) {
      this.advance();
      return '>';
    }
    if (this.check(TokenType.REF_LT)) {
      this.advance();
      return '<';
    }
    if (this.check(TokenType.REF_LTGT)) {
      this.advance();
      return '<>';
    }
    if (this.check(TokenType.REF_DASH)) {
      this.advance();
      return '-';
    }
    if (this.check(TokenType.REF_TILDE)) {
      this.advance();
      return '~';
    }

    this.error(
      'リレーション演算子が必要です（>, <, -, <>, ~）',
      'EXPECTED_REF_OPERATOR'
    );
    return '>';
  }

  private parseRefSettings(): RefSettings {
    const settings: RefSettings = {};

    if (!this.check(TokenType.LBRACKET)) {
      return settings;
    }

    this.advance(); // [

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      if (this.check(TokenType.SWAP_EDGE)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.swapEdge = this.parseBooleanValue();
      } else if (this.check(TokenType.NOTE)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.note = this.parseStringValue();
      } else if (this.check(TokenType.COMMA)) {
        this.advance();
      } else {
        this.advance();
      }
    }

    this.expect(TokenType.RBRACKET);
    return settings;
  }

  // ============================================
  // Area (AIR-DML specific)
  // ============================================

  private parseArea(): AreaNode {
    const start = this.currentPosition();
    this.expect(TokenType.AREA);

    const name = this.parseStringValue();
    const settings = this.parseAreaSettings();
    const { tables, commonColumns, note } = this.parseAreaBody();

    return {
      kind: 'Area',
      range: { start, end: this.currentPosition() },
      name,
      tables,
      settings,
      commonColumns: commonColumns.length > 0 ? commonColumns : undefined,
      note,
    };
  }

  private parseAreaSettings(): AreaSettings {
    const settings: AreaSettings = {};

    if (!this.check(TokenType.LBRACKET)) {
      return settings;
    }

    this.advance(); // [

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      if (this.check(TokenType.POS_X)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.posX = this.parseNumberValue();
      } else if (this.check(TokenType.POS_Y)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.posY = this.parseNumberValue();
      } else if (this.check(TokenType.WIDTH)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.width = this.parseNumberValue();
      } else if (this.check(TokenType.HEIGHT)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.height = this.parseNumberValue();
      } else if (this.check(TokenType.COLOR)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.color = this.parseStringValue();
      } else if (this.check(TokenType.DATABASE_TYPE)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.databaseType = this.parseStringValue();
      } else if (this.check(TokenType.LABEL_HORIZONTAL)) {
        this.advance();
        this.expect(TokenType.COLON);
        const val = this.parseStringValue();
        if (val === 'left' || val === 'center' || val === 'right') {
          settings.labelHorizontal = val;
        }
      } else if (this.check(TokenType.LABEL_VERTICAL)) {
        this.advance();
        this.expect(TokenType.COLON);
        const val = this.parseStringValue();
        if (val === 'top' || val === 'center' || val === 'bottom') {
          settings.labelVertical = val;
        }
      } else if (this.check(TokenType.COMMA)) {
        this.advance();
      } else {
        this.advance();
      }
    }

    this.expect(TokenType.RBRACKET);
    return settings;
  }

  private parseAreaBody(): {
    tables: string[];
    commonColumns: ColumnNode[];
    note?: string;
  } {
    const tables: string[] = [];
    const commonColumns: ColumnNode[] = [];
    let note: string | undefined;

    this.expect(TokenType.LBRACE);

    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      this.collectComments();
      if (this.check(TokenType.RBRACE)) break;

      if (this.check(TokenType.COMMON_COLUMNS)) {
        const cols = this.parseCommonColumns();
        commonColumns.push(...cols);
      } else if (this.check(TokenType.NOTE)) {
        note = this.parseInlineNote();
      } else if (this.isIdentifierLike()) {
        // Table name reference
        tables.push(this.parseIdentifier());
      } else {
        this.advance();
      }
    }

    this.expect(TokenType.RBRACE);
    return { tables, commonColumns, note };
  }

  private parseCommonColumns(): ColumnNode[] {
    const columns: ColumnNode[] = [];

    this.expect(TokenType.COMMON_COLUMNS);
    this.expect(TokenType.COLON);
    this.expect(TokenType.LBRACKET);

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      this.collectComments();
      if (this.check(TokenType.RBRACKET)) break;

      if (this.isIdentifierLike()) {
        const column = this.parseColumn();
        this.attachComments(column);
        columns.push(column);
      } else {
        this.advance();
      }
    }

    this.expect(TokenType.RBRACKET);
    return columns;
  }

  // ============================================
  // Indexes
  // ============================================

  private parseIndexes(): IndexNode[] {
    const indexes: IndexNode[] = [];

    this.expect(TokenType.INDEXES);
    this.expect(TokenType.LBRACE);

    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      this.collectComments();
      if (this.check(TokenType.RBRACE)) break;

      if (this.check(TokenType.LPAREN) || this.isIdentifierLike()) {
        const index = this.parseIndex();
        this.attachComments(index);
        indexes.push(index);
      } else {
        this.advance();
      }
    }

    this.expect(TokenType.RBRACE);
    return indexes;
  }

  private parseIndex(): IndexNode {
    const start = this.currentPosition();
    const columns: string[] = [];

    // Single column or composite (col1, col2)
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      while (!this.check(TokenType.RPAREN) && !this.isAtEnd()) {
        if (this.isIdentifierLike()) {
          columns.push(this.parseIdentifier());
        }
        if (this.check(TokenType.COMMA)) {
          this.advance();
        }
      }
      this.expect(TokenType.RPAREN);
    } else {
      columns.push(this.parseIdentifier());
    }

    const settings = this.parseIndexSettings();

    return {
      kind: 'Index',
      range: { start, end: this.currentPosition() },
      columns,
      settings,
    };
  }

  private parseIndexSettings(): IndexSettings {
    const settings: IndexSettings = {};

    if (!this.check(TokenType.LBRACKET)) {
      return settings;
    }

    this.advance(); // [

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      if (this.check(TokenType.UNIQUE)) {
        this.advance();
        settings.unique = true;
      } else if (this.check(TokenType.PK)) {
        this.advance();
        settings.pk = true;
      } else if (this.check(TokenType.NAME)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.name = this.parseStringValue();
      } else if (this.check(TokenType.COMMA)) {
        this.advance();
      } else {
        this.advance();
      }
    }

    this.expect(TokenType.RBRACKET);
    return settings;
  }

  // ============================================
  // Inline Note
  // ============================================

  // ============================================
  // Lineage (T-002)
  // ============================================

  /** Contextual word check: `Lineage` / `Process` / `Join` are not keywords. */
  private isWord(word: string, offset: number = 0): boolean {
    const token = this.peekAt(offset);
    return (
      !!token &&
      token.type === TokenType.IDENTIFIER &&
      token.value.toLowerCase() === word
    );
  }

  private isIdentifierLikeAt(offset: number): boolean {
    const token = this.peekAt(offset);
    if (!token) return false;
    return (
      token.type === TokenType.IDENTIFIER ||
      token.type === TokenType.STRING ||
      this.isKeyword(token.type)
    );
  }

  /**
   * `Lineage <name> {` or `Lineage <name> [ … ] {` at the current position.
   * The `{` after the settings is required: `lineage varchar [not null]` is a
   * valid column, and a column is never followed by `{`. Without this, error
   * recovery in documents without Lineage would change (T-002).
   */
  private isLineageStart(): boolean {
    if (!this.isWord('lineage') || !this.isIdentifierLikeAt(1)) return false;
    const after = this.peekAt(2)?.type;
    if (after === TokenType.LBRACE) return true;
    if (after !== TokenType.LBRACKET) return false;
    for (let i = 3; ; i++) {
      const type = this.peekAt(i)?.type;
      if (
        type === undefined ||
        type === TokenType.EOF ||
        type === TokenType.LBRACE ||
        type === TokenType.RBRACE ||
        type === TokenType.LBRACKET
      ) {
        return false;
      }
      if (type === TokenType.RBRACKET) {
        return this.peekAt(i + 1)?.type === TokenType.LBRACE;
      }
    }
  }

  /** Record a non-fatal problem without stopping the parse. */
  private warn(message: string, code: string, token: Token = this.peek()): void {
    this.errors.push(new ParseError(message, token.start, code));
  }

  /** Skip one unknown `name: value` attribute up to the next `,` or `]`. */
  private skipUnknownAttribute(): void {
    this.advance();
    while (
      !this.isAtEnd() &&
      !this.check(TokenType.COMMA) &&
      !this.check(TokenType.RBRACKET)
    ) {
      this.advance();
    }
  }

  private parseLineageAliasSettings(): { alias?: string } {
    const settings: { alias?: string } = {};
    if (!this.check(TokenType.LBRACKET)) return settings;
    this.advance(); // [
    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      if (this.check(TokenType.ALIAS)) {
        this.advance();
        this.expect(TokenType.COLON);
        settings.alias = this.parseStringValue();
      } else if (this.check(TokenType.COMMA)) {
        this.advance();
      } else {
        this.skipUnknownAttribute();
      }
    }
    this.expect(TokenType.RBRACKET);
    return settings;
  }

  private parseLineage(): LineageNode {
    const start = this.currentPosition();
    this.advance(); // Lineage
    const name = this.parseIdentifier();
    const { alias } = this.parseLineageAliasSettings();
    this.expect(TokenType.LBRACE);

    let note: string | undefined;
    let flow: LineageFlowEdgeNode[] | undefined;
    const processes: LineageProcessNode[] = [];

    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      if (this.check(TokenType.LINE_COMMENT)) {
        this.advance();
      } else if (
        this.check(TokenType.NOTE) &&
        this.peekNext()?.type === TokenType.COLON
      ) {
        note = this.parseInlineNote();
      } else if (
        this.isWord('process') &&
        this.peekNext()?.type === TokenType.NUMBER
      ) {
        const processToken = this.peek();
        this.advance(); // Process
        const no = this.parseProcessNumber();
        if (no === 0) {
          const edges = this.parseLineageFlow();
          if (flow) {
            this.warn(
              'Process 0 が2つあります。最初のものだけを使います',
              'LINEAGE_DUPLICATE_FLOW',
              processToken
            );
          } else {
            flow = edges;
          }
        } else {
          processes.push(this.parseLineageProcess(no));
        }
      } else {
        this.error(
          `Lineage の中で予期しないトークンです: '${this.peek().value}'`,
          'LINEAGE_UNEXPECTED_TOKEN'
        );
      }
    }
    this.expect(TokenType.RBRACE);

    const node: LineageNode = {
      kind: 'Lineage',
      range: { start, end: this.currentPosition() },
      name,
      processes,
    };
    if (alias !== undefined) node.alias = alias;
    if (note !== undefined) node.note = note;
    if (flow !== undefined) node.flow = flow;
    return node;
  }

  private parseProcessNumber(): number {
    const token = this.peek();
    if (token.type !== TokenType.NUMBER || !/^\d+$/.test(token.value)) {
      this.error(
        'Process の番号は0以上の整数で書いてください',
        'LINEAGE_PROCESS_NUMBER'
      );
    }
    this.advance();
    return Number(token.value);
  }

  /** `Process 0 { 1 -> 3  2 -> 3  3 -> target }` (after `Process 0`). */
  private parseLineageFlow(): LineageFlowEdgeNode[] {
    this.expect(TokenType.LBRACE);
    const edges: LineageFlowEdgeNode[] = [];
    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      if (this.check(TokenType.LINE_COMMENT)) {
        this.advance();
        continue;
      }
      let from = this.parseFlowNode();
      if (!this.check(TokenType.ARROW_RIGHT)) {
        this.error(
          "Process 0 には '番号 -> 番号' の形で書いてください",
          'LINEAGE_FLOW_SYNTAX'
        );
      }
      while (this.check(TokenType.ARROW_RIGHT)) {
        this.advance(); // ->
        const to = this.parseFlowNode();
        edges.push({ from, to });
        from = to;
      }
    }
    this.expect(TokenType.RBRACE);
    return edges;
  }

  private parseFlowNode(): number | string {
    const token = this.peek();
    if (token.type === TokenType.NUMBER) {
      if (!/^\d+$/.test(token.value)) {
        this.error(
          'Process 0 の番号は0以上の整数で書いてください',
          'LINEAGE_FLOW_SYNTAX'
        );
      }
      this.advance();
      return Number(token.value);
    }
    if (this.isIdentifierLike()) {
      return this.parseIdentifier();
    }
    this.error(
      'Process 0 には工程の番号か、作られる表の名前を書いてください',
      'LINEAGE_FLOW_SYNTAX'
    );
  }

  /** `Process <no> [<name>] [alias: "…"] { … }` (after the number). */
  private parseLineageProcess(no: number): LineageProcessNode {
    let name: string | undefined;
    if (this.isIdentifierLike()) {
      name = this.parseIdentifier();
    }
    const { alias } = this.parseLineageAliasSettings();
    this.expect(TokenType.LBRACE);

    let note: string | undefined;
    const joins: LineageJoinNode[] = [];
    const columns: LineageColumnNode[] = [];

    while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
      if (this.check(TokenType.LINE_COMMENT)) {
        this.advance();
      } else if (
        this.check(TokenType.NOTE) &&
        this.peekNext()?.type === TokenType.COLON
      ) {
        note = this.parseInlineNote();
      } else if (
        this.isWord('join') &&
        this.isIdentifierLikeAt(1) &&
        this.peekAt(2)?.type === TokenType.COMMA
      ) {
        joins.push(this.parseLineageJoin());
      } else if (
        this.isIdentifierLike() &&
        this.peekNext()?.type === TokenType.ARROW_LEFT
      ) {
        columns.push(this.parseLineageColumn());
      } else {
        this.error(
          `Process の中で予期しないトークンです: '${this.peek().value}'`,
          'LINEAGE_UNEXPECTED_TOKEN'
        );
      }
    }
    this.expect(TokenType.RBRACE);

    const node: LineageProcessNode = { no, joins, columns };
    if (name !== undefined) node.name = name;
    if (alias !== undefined) node.alias = alias;
    if (note !== undefined) node.note = note;
    return node;
  }

  /** `Join A, B [kind, note: "…"] { A.x = B.y … }` */
  private parseLineageJoin(): LineageJoinNode {
    this.advance(); // Join
    const left = this.parseIdentifier();
    this.expect(TokenType.COMMA);
    const right = this.parseIdentifier();

    const node: LineageJoinNode = { left, right, keys: [] };

    if (this.check(TokenType.LBRACKET)) {
      this.advance(); // [
      while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
        const token = this.peek();
        const word = token.value.toLowerCase();
        if (
          token.type === TokenType.IDENTIFIER &&
          (LINEAGE_JOIN_KINDS as readonly string[]).includes(word)
        ) {
          if (node.joinKind !== undefined) {
            this.warn(
              '結合の種類が2つ以上あります。最初のものだけを使います',
              'LINEAGE_MULTIPLE_JOIN_KIND',
              token
            );
          } else {
            node.joinKind = word as LineageJoinKindNode;
          }
          this.advance();
        } else if (
          this.check(TokenType.NOTE) &&
          this.peekNext()?.type === TokenType.COLON
        ) {
          node.note = this.parseInlineNote();
        } else if (this.check(TokenType.COMMA)) {
          this.advance();
        } else {
          this.skipUnknownAttribute();
        }
      }
      this.expect(TokenType.RBRACKET);
    }

    if (this.check(TokenType.LBRACE)) {
      this.advance(); // {
      while (!this.check(TokenType.RBRACE) && !this.isAtEnd()) {
        if (this.check(TokenType.LINE_COMMENT)) {
          this.advance();
          continue;
        }
        const l = this.parseLineageColumnRef();
        this.expect(TokenType.EQUALS);
        const r = this.parseLineageColumnRef();
        node.keys.push({ left: l, right: r });
      }
      this.expect(TokenType.RBRACE);
    }

    return node;
  }

  private parseLineageColumnRef(): { source: string; column: string } {
    const source = this.parseIdentifier();
    this.expect(TokenType.DOT);
    const column = this.parseIdentifier();
    return { source, column };
  }

  /** `<column> <- <source>, … [pk, <transform>, note: "…", expr: `…`]` */
  private parseLineageColumn(): LineageColumnNode {
    const name = this.parseIdentifier();
    this.expect(TokenType.ARROW_LEFT);

    const sources: LineageSourceNode[] = [this.parseLineageSource()];
    while (this.check(TokenType.COMMA)) {
      this.advance();
      sources.push(this.parseLineageSource());
    }

    const node: LineageColumnNode = { name, sources };

    if (this.check(TokenType.LBRACKET)) {
      this.advance(); // [
      while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
        const token = this.peek();
        const word = token.value.toLowerCase();
        if (this.check(TokenType.PK)) {
          node.pk = true;
          this.advance();
        } else if (
          token.type === TokenType.IDENTIFIER &&
          (LINEAGE_TRANSFORMS as readonly string[]).includes(word)
        ) {
          if (node.transform !== undefined) {
            this.warn(
              '加工の種類は1つの列に1つまでです。最初のものだけを使います',
              'LINEAGE_MULTIPLE_TRANSFORM',
              token
            );
          } else {
            node.transform = word as LineageTransformNode;
          }
          this.advance();
        } else if (
          this.check(TokenType.NOTE) &&
          this.peekNext()?.type === TokenType.COLON
        ) {
          node.note = this.parseInlineNote();
        } else if (
          this.isWord('expr') &&
          this.peekNext()?.type === TokenType.COLON
        ) {
          this.advance(); // expr
          this.advance(); // :
          node.expr = this.parseStringValue();
        } else if (this.check(TokenType.COMMA)) {
          this.advance();
        } else {
          this.skipUnknownAttribute();
        }
      }
      this.expect(TokenType.RBRACKET);
    }

    return node;
  }

  /**
   * A column source:
   *   `name.column` (a table's or a process's column),
   *   `name` (the whole table; counting rows),
   *   `"…"` / `'…'` (a constant). A double-quoted name followed by `.` is a
   *   quoted source name, not a constant.
   */
  private parseLineageSource(): LineageSourceNode {
    const token = this.peek();
    if (
      token.type === TokenType.SINGLE_STRING ||
      (token.type === TokenType.STRING &&
        this.peekNext()?.type !== TokenType.DOT)
    ) {
      this.advance();
      return { kind: 'constant', value: token.value };
    }
    const source = this.parseIdentifier();
    if (this.check(TokenType.DOT)) {
      this.advance();
      const column = this.parseIdentifier();
      return { kind: 'column', source, column };
    }
    return { kind: 'table', source };
  }

  private parseInlineNote(): string {
    this.expect(TokenType.NOTE);
    this.expect(TokenType.COLON);
    return this.parseStringValue();
  }

  // ============================================
  // Helper methods
  // ============================================

  private parseIdentifier(): string {
    const token = this.peek();
    if (token.type === TokenType.IDENTIFIER) {
      this.advance();
      return token.value;
    }
    if (token.type === TokenType.STRING) {
      this.advance();
      return token.value;
    }
    // Keywords can also be identifiers in some contexts
    if (this.isKeyword(token.type)) {
      this.advance();
      return token.value;
    }

    this.error('識別子が必要です', 'EXPECTED_IDENTIFIER');
    return '';
  }

  private parseNameOrString(): string {
    const token = this.peek();
    if (token.type === TokenType.STRING) {
      this.advance();
      return token.value;
    }
    if (token.type === TokenType.IDENTIFIER) {
      this.advance();
      return token.value;
    }

    this.error('名前または文字列が必要です', 'EXPECTED_NAME');
    return '';
  }

  private parseStringValue(): string {
    const token = this.peek();
    if (
      token.type === TokenType.STRING ||
      token.type === TokenType.SINGLE_STRING ||
      token.type === TokenType.BACKTICK_STRING
    ) {
      this.advance();
      return token.value;
    }
    if (token.type === TokenType.IDENTIFIER) {
      this.advance();
      return token.value;
    }

    this.error('文字列が必要です', 'EXPECTED_STRING');
    return '';
  }

  private parseNumberValue(): number {
    const token = this.peek();
    if (token.type === TokenType.NUMBER) {
      this.advance();
      return parseFloat(token.value);
    }

    this.error('数値が必要です', 'EXPECTED_NUMBER');
    return 0;
  }

  private parseBooleanValue(): boolean {
    const token = this.peek();
    if (token.type === TokenType.IDENTIFIER) {
      this.advance();
      return token.value.toLowerCase() === 'true';
    }
    if (token.type === TokenType.NUMBER) {
      this.advance();
      return token.value !== '0';
    }

    this.advance();
    return false;
  }

  private isIdentifierLike(): boolean {
    const token = this.peek();
    return (
      token.type === TokenType.IDENTIFIER ||
      token.type === TokenType.STRING ||
      this.isKeyword(token.type)
    );
  }

  private isKeyword(type: TokenType): boolean {
    // Delegate to the keyword set derived from KEYWORDS so every keyword
    // (including constraint keywords like `hidden`/`obsolete`/`values`/
    // `default`) can be used as a column / identifier name. Avoids the list
    // drifting out of sync when new keywords are introduced.
    return isKeywordType(type);
  }

  // ============================================
  // Token navigation
  // ============================================

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private peekNext(): Token | undefined {
    return this.tokens[this.pos + 1];
  }

  private peekAt(n: number): Token | undefined {
    return this.tokens[this.pos + n];
  }

  private advance(): Token {
    const token = this.tokens[this.pos];
    if (!this.isAtEnd()) {
      this.pos++;
    }
    return token;
  }

  private check(type: TokenType): boolean {
    return this.peek().type === type;
  }

  private expect(type: TokenType): Token {
    if (this.check(type)) {
      return this.advance();
    }

    const token = this.peek();
    const expected = this.tokenTypeName(type);
    this.error(
      `'${expected}' が必要ですが、'${token.value}' が見つかりました`,
      'UNEXPECTED_TOKEN'
    );

    // Return a dummy token to continue parsing
    return token;
  }

  private isAtEnd(): boolean {
    return this.peek().type === TokenType.EOF;
  }

  private currentPosition(): SourcePosition {
    return this.peek().start;
  }

  // ============================================
  // Comments
  // ============================================

  private collectComments(): void {
    while (this.check(TokenType.LINE_COMMENT)) {
      this.pendingComments.push(this.advance().value);
    }
  }

  private consumePendingComments(): string[] {
    const comments = [...this.pendingComments];
    this.pendingComments = [];
    return comments;
  }

  private attachComments(node: { leadingComments?: string[] }): void {
    if (this.pendingComments.length > 0) {
      node.leadingComments = [...this.pendingComments];
      this.pendingComments = [];
    }
  }

  // ============================================
  // Error handling
  // ============================================

  private error(message: string, code: string): never {
    throw new ParseError(message, this.currentPosition(), code);
  }

  private synchronize(): void {
    // Skip tokens until we find a sync point
    while (!this.isAtEnd()) {
      const type = this.peek().type;
      // RBRACE is consumed to avoid infinite loops
      if (type === TokenType.RBRACE) {
        this.advance();
        return;
      }
      // For other sync points, don't consume - let the parser handle them
      if (
        type === TokenType.PROJECT ||
        type === TokenType.TABLE ||
        type === TokenType.REF ||
        type === TokenType.AREA ||
        this.isLineageStart()
      ) {
        return;
      }
      this.advance();
    }
  }

  /**
   * Skip a whole block that starts at `startPos`, counting nested braces, and
   * leave the position just after its closing `}`. Used to recover from an
   * error inside a Lineage block (T-002).
   */
  private skipBlockFrom(startPos: number): void {
    this.pos = startPos;
    this.advance(); // the keyword itself
    // Find the opening brace, but stop at the next top-level definition if the
    // block never opens.
    while (!this.isAtEnd() && !this.check(TokenType.LBRACE)) {
      if (
        (this.isTopLevelKeyword() && this.startsNewTopLevelDefinition()) ||
        this.isLineageStart()
      ) {
        return;
      }
      this.advance();
    }
    let depth = 0;
    while (!this.isAtEnd()) {
      const type = this.advance().type;
      if (type === TokenType.LBRACE) {
        depth++;
      } else if (type === TokenType.RBRACE) {
        depth--;
        if (depth === 0) return;
      }
    }
  }

  /**
   * After parsing a non-Lineage block, reject it when it contains a symbol
   * that is only valid inside Lineage (`<-`, `->`, `=`). The block is dropped
   * and the error is recorded; the rest of the document is still parsed.
   */
  private acceptNonLineageBlock(startPos: number): boolean {
    for (let i = startPos; i < this.pos; i++) {
      const token = this.tokens[i];
      if (LINEAGE_ONLY_SYMBOLS.has(token.type)) {
        this.errors.push(
          new ParseError(
            `'${token.value}' は Lineage ブロックの中でだけ使えます`,
            token.start,
            'LINEAGE_SYMBOL_OUTSIDE'
          )
        );
        return false;
      }
    }
    return true;
  }

  private tokenTypeName(type: TokenType): string {
    const names: Partial<Record<TokenType, string>> = {
      [TokenType.LBRACE]: '{',
      [TokenType.RBRACE]: '}',
      [TokenType.LBRACKET]: '[',
      [TokenType.RBRACKET]: ']',
      [TokenType.LPAREN]: '(',
      [TokenType.RPAREN]: ')',
      [TokenType.COLON]: ':',
      [TokenType.COMMA]: ',',
      [TokenType.DOT]: '.',
    };
    return names[type] ?? type;
  }
}

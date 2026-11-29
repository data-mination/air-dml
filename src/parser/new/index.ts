/**
 * AIR-DML New Parser Public API
 *
 * This module provides the new independent AIR-DML parser implementation.
 * It replaces the @dbml/core dependency with a hand-written recursive descent parser.
 */

import { Lexer, LexerError } from './lexer.js';
import { Parser, ParseError } from './parser.js';
import { transformAstToDiagram, type TransformOptions } from './transformer.js';
import type {
  Diagram,
  ParseResult,
  Lineage,
  LineageProcess,
  LineageSource,
} from '../../types/index.js';

// Re-export types and classes
export { Lexer, LexerError } from './lexer.js';
export { Parser, ParseError } from './parser.js';
export { transformAstToDiagram, type TransformOptions } from './transformer.js';
export type * from './ast.js';
export type * from './tokens.js';

/**
 * Parse AIR-DML text to Diagram object
 *
 * @param airDmlText - AIR-DML formatted text
 * @param options - Parse options
 * @returns ParseResult with diagram and any errors/warnings
 */
export function parseAirDML(
  airDmlText: string,
  options: TransformOptions = {}
): ParseResult {
  try {
    // Step 1: Tokenize
    const lexer = new Lexer(airDmlText);
    const tokens = lexer.tokenize();

    // Step 2: Parse
    const parser = new Parser(tokens);
    const { ast, errors: parseErrors } = parser.parse();

    // Collect warnings from parse errors that aren't fatal.
    // ParseError's message already starts with "[line:column]", so do not add it again.
    const warnings = parseErrors.map((err) => err.message);

    // Step 3: Transform to Diagram
    const diagram = transformAstToDiagram(ast, options);

    // Mark FK columns based on references
    markForeignKeyColumns(diagram);

    return {
      success: true,
      diagram,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  } catch (error) {
    return {
      success: false,
      error: describeParseFailure(error),
    };
  }
}

/**
 * Message for a failure thrown while parsing (shared with parseAirDMLFiles)
 */
export function describeParseFailure(error: unknown): string {
  if (error instanceof LexerError) {
    return `字句解析エラー: ${error.message}`;
  }
  if (error instanceof ParseError) {
    return `構文解析エラー: ${error.message}`;
  }
  if (error instanceof Error) {
    return `パースエラー: ${error.message}`;
  }
  return '不明なエラーが発生しました';
}

/**
 * Mark columns as FK based on reference definitions
 */
export function markForeignKeyColumns(diagram: Diagram): void {
  for (const ref of diagram.references) {
    const fromTable = diagram.tables.find((t) => t.id === ref.fromTable);
    if (fromTable) {
      const fromColumn = fromTable.columns.find(
        (c) => c.name === ref.fromColumn
      );
      if (fromColumn) {
        fromColumn.fk = true;
      }
    }
  }
}

/**
 * Export Diagram to AIR-DML text
 *
 * @param diagram - Diagram object
 * @returns AIR-DML formatted text
 */
export function exportToAirDML(diagram: Diagram): string {
  let airDml = '';

  // Helper function to format leading comments
  const formatComments = (comments?: string[]): string => {
    if (!comments || comments.length === 0) return '';
    return comments.map((c) => `// ${c}\n`).join('');
  };

  // Project header
  const projectName = diagram.project || diagram.name || 'Untitled';
  airDml += `Project ${escapeIdentifier(projectName)} {\n`;
  airDml += `  database_type: '${diagram.database || 'PostgreSQL'}'\n`;
  if (diagram.note) {
    airDml += formatBlockNote('  ', diagram.note);
  }
  airDml += `}\n\n`;

  // Tables
  diagram.tables.forEach((table) => {
    airDml += formatComments(table.leadingComments);
    const tableAttrs: string[] = [];

    if (table.logicalName) {
      tableAttrs.push(`alias: "${escapeString(table.logicalName)}"`);
    }

    if (table.pos) {
      tableAttrs.push(`pos_x: ${table.pos.x}`);
      tableAttrs.push(`pos_y: ${table.pos.y}`);
    }

    if (table.color) {
      tableAttrs.push(`color: "${table.color}"`);
    }

    const attrStr = tableAttrs.length > 0 ? ` [${tableAttrs.join(', ')}]` : '';
    airDml += `Table ${escapeIdentifier(table.name)}${attrStr} {\n`;

    // Columns
    table.columns.forEach((column) => {
      airDml += formatComments(column.leadingComments);
      const constraints: string[] = [];
      if (column.pk) constraints.push('pk');
      if (column.fk) constraints.push('fk');
      if (column.unique) constraints.push('unique');
      if (column.notNull) constraints.push('not null');
      if (column.increment) constraints.push('increment');
      if (column.hidden) constraints.push('hidden');
      if (column.obsolete) constraints.push('obsolete');

      if (column.logicalName) {
        constraints.push(`alias: "${escapeString(column.logicalName)}"`);
      }

      if (column.note) {
        constraints.push(`note: "${escapeString(column.note)}"`);
      }

      if (column.values) {
        constraints.push(`values: "${escapeString(column.values)}"`);
      }

      if (column.defaultValue !== undefined && column.defaultValue !== '') {
        constraints.push(`default: "${escapeString(column.defaultValue)}"`);
      }

      const escapedType = column.type.includes(' ') ? `"${column.type}"` : column.type;
      const typeStr = column.typeParams
        ? `${escapedType}(${column.typeParams})`
        : escapedType;

      const constraintStr =
        constraints.length > 0 ? ` [${constraints.join(', ')}]` : '';

      airDml += `  ${escapeIdentifier(column.name)} ${typeStr}${constraintStr}\n`;
    });

    if (table.note) {
      airDml += '\n' + formatBlockNote('  ', table.note);
    }

    airDml += `}\n\n`;
  });

  // References
  diagram.references.forEach((ref) => {
    airDml += formatComments(ref.leadingComments);

    const fromTable = diagram.tables.find((t) => t.id === ref.fromTable);
    const toTable = diagram.tables.find((t) => t.id === ref.toTable);

    if (fromTable && toTable) {
      const relSymbol = getRelationshipSymbol(ref.type);

      const refAttrs: string[] = [];
      if (ref.swapEdge) {
        refAttrs.push('swapEdge: true');
      }
      if (ref.note) {
        refAttrs.push(`note: "${escapeString(ref.note)}"`);
      }
      const attrStr = refAttrs.length > 0 ? ` [${refAttrs.join(', ')}]` : '';

      airDml += `Ref: ${escapeIdentifier(fromTable.name)}.${escapeIdentifier(ref.fromColumn)} ${relSymbol} ${escapeIdentifier(toTable.name)}.${escapeIdentifier(ref.toColumn)}${attrStr}\n`;
    }
  });

  airDml += '\n';

  // Areas
  if (diagram.areas && diagram.areas.length > 0) {
    diagram.areas.forEach((area) => {
      airDml += formatComments(area.leadingComments);

      const tablesInArea = diagram.tables.filter((t) =>
        t.areaIds?.includes(area.id)
      );
      const tableNames = tablesInArea.map((table) =>
        escapeIdentifier(table.name)
      );

      if (tableNames.length > 0 || area.commonColumns?.length || area.note) {
        const areaAttrs: string[] = [];
        if (area.pos) {
          areaAttrs.push(`pos_x: ${area.pos.x}`);
          areaAttrs.push(`pos_y: ${area.pos.y}`);
        }
        if (area.width) {
          areaAttrs.push(`width: ${area.width}`);
        }
        if (area.height) {
          areaAttrs.push(`height: ${area.height}`);
        }
        if (area.color) {
          areaAttrs.push(`color: "${area.color}"`);
        }
        if (area.labelHorizontal) {
          areaAttrs.push(`labelHorizontal: "${area.labelHorizontal}"`);
        }
        if (area.labelVertical) {
          areaAttrs.push(`labelVertical: "${area.labelVertical}"`);
        }

        const attrStr =
          areaAttrs.length > 0 ? ` [${areaAttrs.join(', ')}]` : '';
        airDml += `Area "${escapeString(area.name)}"${attrStr} {\n`;

        tableNames.forEach((name) => {
          airDml += `  ${name}\n`;
        });

        // Export database_type
        if (area.databaseType) {
          airDml += `\n  database_type: "${area.databaseType}"\n`;
        }

        // Export CommonColumns
        if (area.commonColumns && area.commonColumns.length > 0) {
          airDml += `\n  CommonColumns: [\n`;
          area.commonColumns.forEach((column) => {
            const constraints: string[] = [];
            if (column.pk) constraints.push('pk');
            if (column.fk) constraints.push('fk');
            if (column.unique) constraints.push('unique');
            if (column.notNull) constraints.push('not null');
            if (column.increment) constraints.push('increment');

            if (column.logicalName) {
              constraints.push(`alias: "${escapeString(column.logicalName)}"`);
            }

            const escapedType = column.type.includes(' ') ? `"${column.type}"` : column.type;
            const typeStr = column.typeParams
              ? `${escapedType}(${column.typeParams})`
              : escapedType;

            const constraintStr =
              constraints.length > 0 ? ` [${constraints.join(', ')}]` : '';

            airDml += `    ${escapeIdentifier(column.name)} ${typeStr}${constraintStr}\n`;
          });
          airDml += `  ]\n`;
        }

        // Export Note
        if (area.note) {
          airDml += '\n' + formatBlockNote('  ', area.note);
        }

        airDml += `}\n\n`;
      }
    });
  }

  // Lineages (T-002)
  if (diagram.lineages && diagram.lineages.length > 0) {
    diagram.lineages.forEach((lineage) => {
      airDml += formatComments(lineage.leadingComments);
      airDml += formatLineage(lineage);
    });
  }

  return airDml.trim();
}

// ===== Lineage (T-002) =====

function formatLineage(lineage: Lineage): string {
  let out = `Lineage ${escapeIdentifier(lineage.name)}`;
  if (lineage.logicalName) {
    out += ` [alias: "${escapeString(lineage.logicalName)}"]`;
  }
  out += ' {\n';

  const sections: string[] = [];
  if (lineage.note) {
    sections.push(formatBlockNote('  ', lineage.note));
  }
  if (lineage.flow) {
    let flow = '  Process 0 {\n';
    lineage.flow.forEach((edge) => {
      flow += `    ${formatFlowNode(edge.from)} -> ${formatFlowNode(edge.to)}\n`;
    });
    flow += '  }\n';
    sections.push(flow);
  }
  lineage.processes.forEach((process) => {
    sections.push(formatLineageProcess(process));
  });

  out += sections.join('\n');
  out += '}\n\n';
  return out;
}

function formatFlowNode(node: number | string): string {
  return typeof node === 'number' ? String(node) : escapeIdentifier(node);
}

function formatLineageProcess(process: LineageProcess): string {
  let out = `  Process ${process.no}`;
  if (process.name) {
    out += ` ${escapeIdentifier(process.name)}`;
  }
  if (process.logicalName) {
    out += ` [alias: "${escapeString(process.logicalName)}"]`;
  }
  out += ' {\n';

  process.joins.forEach((join) => {
    const attrs: string[] = [];
    if (join.kind) attrs.push(join.kind);
    if (join.note) attrs.push(`note: "${escapeString(join.note)}"`);
    out += `    Join ${escapeIdentifier(join.left)}, ${escapeIdentifier(join.right)}`;
    if (attrs.length > 0) out += ` [${attrs.join(', ')}]`;
    if (join.keys.length > 0) {
      out += ' {\n';
      join.keys.forEach((key) => {
        out += `      ${formatColumnRef(key.left)} = ${formatColumnRef(key.right)}\n`;
      });
      out += '    }\n';
    } else {
      out += '\n';
    }
  });
  if (process.joins.length > 0 && process.columns.length > 0) {
    out += '\n';
  }

  process.columns.forEach((column) => {
    const sources = column.sources.map(formatLineageSource).join(', ');
    const attrs: string[] = [];
    if (column.pk) attrs.push('pk');
    if (column.transform) attrs.push(column.transform);
    if (column.note) attrs.push(`note: "${escapeString(column.note)}"`);
    if (column.expr !== undefined) {
      attrs.push(`expr: \`${escapeBacktick(column.expr)}\``);
    }
    out += `    ${escapeIdentifier(column.name)} <- ${sources}`;
    if (attrs.length > 0) out += ` [${attrs.join(', ')}]`;
    out += '\n';
  });

  if (process.note) {
    out += formatBlockNote('    ', process.note);
  }
  out += '  }\n';
  return out;
}

function formatColumnRef(ref: { source: string; column: string }): string {
  return `${escapeIdentifier(ref.source)}.${escapeIdentifier(ref.column)}`;
}

function formatLineageSource(source: LineageSource): string {
  switch (source.kind) {
    case 'column':
      return formatColumnRef(source);
    case 'table':
      return escapeIdentifier(source.source);
    case 'constant':
      return `"${escapeString(source.value)}"`;
  }
}

function escapeBacktick(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`');
}

// ===== Helper Functions =====

function getRelationshipSymbol(relType?: string): string {
  switch (relType) {
    case 'many-to-one':
      return '>';
    case 'one-to-many':
      return '<';
    case 'one-to-one':
      return '-';
    case 'many-to-many':
      return '<>';
    case 'any':
    case 'ai-inferred':
      return '~';
    default:
      return '>';
  }
}

function escapeIdentifier(name: string): string {
  if (/[^a-zA-Z0-9_]/.test(name)) {
    return `"${name.replace(/"/g, '\\"')}"`;
  }
  return name;
}

function escapeString(str: string | undefined): string {
  if (!str) return '';
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/**
 * Format a block-level `Note:` value.
 *
 * Multi-line notes are emitted as a triple-quoted (heredoc) block so the text
 * stays readable and round-trips faithfully through the lexer. Single-line
 * notes keep the compact double-quoted form. The triple-quoted form is only
 * used when the note does not itself contain the `'''` delimiter.
 *
 * @param indent leading indentation of the `Note:` keyword (e.g. '  ')
 */
function formatBlockNote(indent: string, note: string): string {
  if (note.includes('\n') && !note.includes("'''")) {
    const body = note
      .split('\n')
      .map((line) => (line === '' ? '' : `${indent}  ${line}`))
      .join('\n');
    return `${indent}Note: '''\n${body}\n${indent}'''\n`;
  }
  return `${indent}Note: "${escapeString(note)}"\n`;
}

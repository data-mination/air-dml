/**
 * Read several AIR-DML files as one model (T-006)
 *
 * Files are chosen by the prefix of the file name (the part of the file name
 * before its first `.`), so they can be chosen before they are read. No syntax
 * is added: each chosen file is parsed with the same rules as
 * parseAirDMLSafe, the syntax trees are combined, and then the combined tree
 * is turned into a Diagram once, so that `Ref`, `Area` and `Lineage` may point
 * to tables written in another file.
 */

import { Lexer } from './new/lexer.js';
import { Parser } from './new/parser.js';
import { transformAstToDiagram } from './new/transformer.js';
import { describeParseFailure, markForeignKeyColumns } from './new/index.js';
import type {
  AreaNode,
  AreaSettings,
  ProgramNode,
  ProjectNode,
} from './new/ast.js';
import type {
  AirDMLFile,
  ParseAirDMLFilesOptions,
  ParseResult,
} from '../types/index.js';

/** Area attributes compared between files, with the name written in AIR-DML */
const AREA_SETTING_NAMES: [keyof AreaSettings, string][] = [
  ['posX', 'pos_x'],
  ['posY', 'pos_y'],
  ['width', 'width'],
  ['height', 'height'],
  ['color', 'color'],
  ['databaseType', 'database_type'],
  ['labelHorizontal', 'labelHorizontal'],
  ['labelVertical', 'labelVertical'],
];

/** An Area being combined, and the file each attribute came from */
interface MergedArea {
  node: AreaNode;
  fileIndex: number;
  attributeFiles: Map<string, string>;
}

/**
 * The prefix of a file name: the part of the file name (after the last `/` or
 * `\`) before its first `.`. `shop.core.aml`, `shop.raw.aml` and `shop.aml`
 * all have the prefix `shop`.
 */
function fileNamePrefix(name: string): string {
  const base = name.slice(
    Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1
  );
  const dot = base.indexOf('.');
  return dot === -1 ? base : base.slice(0, dot);
}

/**
 * Parse several AIR-DML files and combine the files of one prefix into one
 * Diagram.
 *
 * @param files - files in order (the order of tables, Area members, etc.)
 * @param options - `project`: the file name prefix to combine; `diagramId`
 * @returns ParseResult. Warnings, and errors for a file that cannot be read,
 *   start with the file name. Errors for tables of the same name and for
 *   file name prefixes list the file names in the message.
 */
export function parseAirDMLFiles(
  files: readonly AirDMLFile[],
  options: ParseAirDMLFilesOptions = {}
): ParseResult {
  // Step 1: choose the files by the prefix of the file name, before reading.
  const prefixes = files.map((file) => fileNamePrefix(file.name));
  const prefixList = (): string =>
    files.map((file, i) => `"${prefixes[i]}"（${file.name}）`).join(', ');

  let prefix: string;
  if (options.project !== undefined) {
    prefix = options.project;
    if (!prefixes.includes(prefix)) {
      return {
        success: false,
        error:
          files.length === 0
            ? `接頭辞が "${prefix}" のファイルがありません（ファイルがありません）`
            : `接頭辞が "${prefix}" のファイルがありません。見つかった接頭辞: ${prefixList()}`,
      };
    }
  } else {
    const distinct = [...new Set(prefixes)];
    if (distinct.length === 0) {
      return { success: false, error: 'ファイルがありません' };
    }
    if (distinct.length > 1) {
      return {
        success: false,
        error: `ファイル名の接頭辞が2つ以上あります: ${prefixList()}。合わせる接頭辞を options.project で指定してください`,
      };
    }
    prefix = distinct[0];
  }

  // Step 2: read the chosen files and combine their syntax trees in file
  // order. Files of another prefix are not read.
  const warnings: string[] = [];
  let merged: ProgramNode | undefined;
  const projectFiles = new Map<string, string>();
  const tableFiles = new Map<string, number>();
  const mergedAreas = new Map<string, MergedArea>();

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (prefixes[i] !== prefix) {
      warnings.push(
        `${file.name}: 接頭辞 "${prefixes[i]}" が "${prefix}" と違うため、読まずに合わせません`
      );
      continue;
    }

    let ast: ProgramNode;
    let parseWarnings: string[];
    try {
      const tokens = new Lexer(file.text).tokenize();
      const result = new Parser(tokens).parse();
      ast = result.ast;
      parseWarnings = result.errors.map((err) => err.message);
    } catch (error) {
      return {
        success: false,
        error: `${file.name}: ${describeParseFailure(error)}`,
      };
    }

    const project = ast.project;
    if (project && project.name !== prefix) {
      warnings.push(
        `${file.name}: Project "${project.name}" がファイル名の接頭辞 "${prefix}" と違います（合わせます）`
      );
    }
    warnings.push(...parseWarnings.map((w) => `${file.name}: ${w}`));

    if (!merged) {
      merged = {
        kind: 'Program',
        range: ast.range,
        tables: [],
        refs: [],
        areas: [],
        lineages: [],
      };
    }

    // Project: the first file that writes it gives the name.
    if (project) {
      if (!merged.project) {
        merged.project = { ...project, settings: { ...project.settings } };
        recordProjectFiles(project, file.name, projectFiles);
      } else {
        mergeProject(merged.project, project, file.name, projectFiles, warnings);
      }
    }

    // Tables: the same name in two files is an error. Within one file the
    // current behaviour (both are kept) does not change.
    for (const table of ast.tables) {
      const first = tableFiles.get(table.name);
      if (first !== undefined && first !== i) {
        return {
          success: false,
          error: `同じ名前の表が2つのファイルにあります: ${table.name}（${files[first].name}, ${file.name}）`,
        };
      }
      tableFiles.set(table.name, i);
    }
    merged.tables.push(...ast.tables);

    // Ref and Lineage are resolved after every table is combined.
    merged.refs.push(...ast.refs);
    merged.lineages.push(...ast.lineages);

    // Area: an Area of an earlier file with the same name takes this one in.
    for (const area of ast.areas) {
      const earlier = mergedAreas.get(area.name);
      if (earlier && earlier.fileIndex < i) {
        mergeArea(earlier, area, file.name, warnings);
        continue;
      }
      const copy = copyArea(area);
      merged.areas.push(copy);
      if (!earlier) {
        const attributeFiles = new Map<string, string>();
        recordAreaFiles(copy, file.name, attributeFiles);
        mergedAreas.set(area.name, { node: copy, fileIndex: i, attributeFiles });
      }
    }
  }

  // At least one file has the prefix (checked in step 1).
  const program = merged!;
  if (!program.project) {
    // No file writes Project: the prefix is the Project name.
    program.project = {
      kind: 'Project',
      range: program.range,
      name: prefix,
      settings: {},
    };
  }

  // Step 3: turn the combined tree into a Diagram, as parseAirDMLSafe does.
  try {
    const diagram = transformAstToDiagram(program, {
      diagramId: options.diagramId,
    });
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

function recordProjectFiles(
  project: ProjectNode,
  fileName: string,
  files: Map<string, string>
): void {
  if (project.settings.databaseType !== undefined) {
    files.set('database_type', fileName);
  }
  if (project.settings.note !== undefined) files.set('Note', fileName);
}

/** Use the earlier value of each Project attribute; warn when they differ. */
function mergeProject(
  target: ProjectNode,
  project: ProjectNode,
  fileName: string,
  files: Map<string, string>,
  warnings: string[]
): void {
  const attributes: ['databaseType' | 'note', string][] = [
    ['databaseType', 'database_type'],
    ['note', 'Note'],
  ];
  for (const [key, label] of attributes) {
    const value = project.settings[key];
    if (value === undefined) continue;
    const current = target.settings[key];
    if (current === undefined) {
      target.settings[key] = value;
      files.set(label, fileName);
    } else if (current !== value) {
      warnings.push(
        `${fileName}: Project "${target.name}" の ${label} が、先に書いたもの（${files.get(label)}）と食い違います。先のものを使います`
      );
    }
  }
}

function copyArea(area: AreaNode): AreaNode {
  const copy: AreaNode = {
    ...area,
    tables: [...area.tables],
    settings: { ...area.settings },
  };
  if (area.commonColumns) copy.commonColumns = [...area.commonColumns];
  if (area.leadingComments) copy.leadingComments = [...area.leadingComments];
  return copy;
}

function recordAreaFiles(
  area: AreaNode,
  fileName: string,
  files: Map<string, string>
): void {
  for (const [key, label] of AREA_SETTING_NAMES) {
    if (area.settings[key] !== undefined) files.set(label, fileName);
  }
  if (area.note !== undefined) files.set('Note', fileName);
}

/**
 * Take an Area of a later file into the Area of an earlier file with the same
 * name: add its tables (in file order) and CommonColumns (the earlier column
 * wins on the same name), and keep the earlier attribute values, warning when
 * they differ.
 */
function mergeArea(
  target: MergedArea,
  area: AreaNode,
  fileName: string,
  warnings: string[]
): void {
  const node = target.node;

  for (const table of area.tables) {
    if (!node.tables.includes(table)) node.tables.push(table);
  }

  if (area.commonColumns && area.commonColumns.length > 0) {
    const columns = node.commonColumns ?? [];
    for (const column of area.commonColumns) {
      if (!columns.some((c) => c.name === column.name)) columns.push(column);
    }
    node.commonColumns = columns;
  }

  const conflicts: string[] = [];
  const settings = node.settings as Record<string, unknown>;
  for (const [key, label] of AREA_SETTING_NAMES) {
    const value = area.settings[key];
    if (value === undefined) continue;
    if (settings[key] === undefined) {
      settings[key] = value;
      target.attributeFiles.set(label, fileName);
    } else if (settings[key] !== value) {
      conflicts.push(label);
    }
  }
  if (area.note !== undefined) {
    if (node.note === undefined) {
      node.note = area.note;
      target.attributeFiles.set('Note', fileName);
    } else if (node.note !== area.note) {
      conflicts.push('Note');
    }
  }
  for (const label of conflicts) {
    warnings.push(
      `${fileName}: Area "${node.name}" の ${label} が、先に書いたもの（${target.attributeFiles.get(label)}）と食い違います。先のものを使います`
    );
  }

  if (area.leadingComments && area.leadingComments.length > 0) {
    node.leadingComments = [
      ...(node.leadingComments ?? []),
      ...area.leadingComments,
    ];
  }
}

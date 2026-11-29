/**
 * Read several AIR-DML files as one model (T-006)
 *
 * Files whose `Project` has the same name are combined into one Diagram.
 * No syntax is added: each file is parsed with the same rules as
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

interface ParsedFile {
  name: string;
  ast: ProgramNode;
  warnings: string[];
}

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
 * Parse several AIR-DML files and combine the files of one `Project` into
 * one Diagram.
 *
 * @param files - files in order (the order of tables, Area members, etc.)
 * @param options - `project`: the Project name to combine; `diagramId`
 * @returns ParseResult. Warnings, and errors for a file that cannot be read,
 *   start with the file name. Errors for tables of the same name and for
 *   `Project` names list the file names in the message.
 */
export function parseAirDMLFiles(
  files: readonly AirDMLFile[],
  options: ParseAirDMLFilesOptions = {}
): ParseResult {
  // Step 1: parse every file. A file that cannot be parsed has no known
  // Project, so the whole call fails (as parseAirDMLSafe does for one text).
  const parsed: ParsedFile[] = [];
  for (const file of files) {
    try {
      const tokens = new Lexer(file.text).tokenize();
      const { ast, errors } = new Parser(tokens).parse();
      parsed.push({
        name: file.name,
        ast,
        warnings: errors.map((err) => err.message),
      });
    } catch (error) {
      return {
        success: false,
        error: `${file.name}: ${describeParseFailure(error)}`,
      };
    }
  }

  // Step 2: decide which Project to combine.
  const found: { name: string; file: string }[] = [];
  for (const p of parsed) {
    if (p.ast.project) {
      found.push({ name: p.ast.project.name, file: p.name });
    }
  }
  const foundList = (): string =>
    found.map((f) => `"${f.name}"（${f.file}）`).join(', ');

  let projectName: string;
  if (options.project !== undefined) {
    projectName = options.project;
    if (!found.some((f) => f.name === projectName)) {
      return {
        success: false,
        error:
          found.length === 0
            ? `Project "${projectName}" のファイルがありません（Project を持つファイルがありません）`
            : `Project "${projectName}" のファイルがありません。見つかった Project: ${foundList()}`,
      };
    }
  } else {
    const names = [...new Set(found.map((f) => f.name))];
    if (names.length === 0) {
      return {
        success: false,
        error: 'Project を持つファイルがありません',
      };
    }
    if (names.length > 1) {
      return {
        success: false,
        error: `Project の名前が2つ以上あります: ${foundList()}。合わせる名前を options.project で指定してください`,
      };
    }
    projectName = names[0];
  }

  // Step 3: combine the syntax trees of the chosen files, in file order.
  const warnings: string[] = [];
  let merged: ProgramNode | undefined;
  let projectFiles: Map<string, string> | undefined;
  const tableFiles = new Map<string, number>();
  const mergedAreas = new Map<string, MergedArea>();

  for (let i = 0; i < parsed.length; i++) {
    const file = parsed[i];
    const project = file.ast.project;
    if (!project) {
      warnings.push(`${file.name}: Project が無いため、合わせません`);
      continue;
    }
    if (project.name !== projectName) {
      warnings.push(
        `${file.name}: Project "${project.name}" は "${projectName}" と違うため、合わせません`
      );
      continue;
    }

    warnings.push(...file.warnings.map((w) => `${file.name}: ${w}`));

    // Project
    if (!merged || !projectFiles) {
      merged = {
        kind: 'Program',
        range: file.ast.range,
        project: { ...project, settings: { ...project.settings } },
        tables: [],
        refs: [],
        areas: [],
        lineages: [],
      };
      projectFiles = new Map();
      recordProjectFiles(project, file.name, projectFiles);
    } else {
      mergeProject(merged.project!, project, file.name, projectFiles, warnings);
    }

    // Tables: the same name in two files is an error. Within one file the
    // current behaviour (both are kept) does not change.
    for (const table of file.ast.tables) {
      const first = tableFiles.get(table.name);
      if (first !== undefined && first !== i) {
        return {
          success: false,
          error: `同じ名前の表が2つのファイルにあります: ${table.name}（${parsed[first].name}, ${file.name}）`,
        };
      }
      tableFiles.set(table.name, i);
    }
    merged.tables.push(...file.ast.tables);

    // Ref and Lineage are resolved after every table is combined.
    merged.refs.push(...file.ast.refs);
    merged.lineages.push(...file.ast.lineages);

    // Area: an Area of an earlier file with the same name takes this one in.
    for (const area of file.ast.areas) {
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

  // Step 4: turn the combined tree into a Diagram, as parseAirDMLSafe does.
  try {
    const diagram = transformAstToDiagram(merged!, {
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

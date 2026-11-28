/**
 * Lineage checks (T-002)
 *
 * Separate from parsing: the parser accepts any well-formed Lineage block, and
 * this function reports structural problems and missing intent with a code,
 * a severity and a location, so that applications can mark them on a diagram.
 */

import type { Diagram, Lineage, LineageProcess } from '../types/index.js';

export type LineageIssueCode =
  | 'LINEAGE_FLOW_CYCLE'
  | 'LINEAGE_FLOW_TARGET'
  | 'LINEAGE_FLOW_UNKNOWN'
  | 'LINEAGE_PROCESS_NOT_IN_FLOW'
  | 'LINEAGE_FLOW_OMITTED'
  | 'LINEAGE_DUPLICATE'
  | 'LINEAGE_NAME_CONFLICT'
  | 'LINEAGE_FLOW_MISSING'
  | 'LINEAGE_JOIN_KIND_MISSING'
  | 'LINEAGE_NOTE_MISSING'
  | 'LINEAGE_TARGET_TABLE_MISSING'
  | 'LINEAGE_TARGET_COLUMNS';

export interface LineageIssue {
  code: LineageIssueCode;
  severity: 'error' | 'warning';
  /** Lineage name */
  lineage: string;
  /** Process number, when the issue is about one process */
  process?: number;
  /** Built column name, when the issue is about one column */
  column?: string;
  message: string;
}

/**
 * Check every Lineage in a diagram.
 *
 * @returns issues in a stable order (by Lineage, then by check); empty when
 *   the diagram has no Lineage or no problem
 */
export function lintLineages(diagram: Diagram): LineageIssue[] {
  const issues: LineageIssue[] = [];
  const lineages = diagram.lineages ?? [];
  const tableNames = new Set(diagram.tables.map((t) => t.name));

  const seen = new Set<string>();
  for (const lineage of lineages) {
    if (seen.has(lineage.name)) {
      issues.push({
        code: 'LINEAGE_DUPLICATE',
        severity: 'error',
        lineage: lineage.name,
        message: `同じ名前の Lineage が2つ以上あります: ${lineage.name}`,
      });
    }
    seen.add(lineage.name);
    issues.push(...lintLineage(lineage, diagram, tableNames));
  }
  return issues;
}

function lintLineage(
  lineage: Lineage,
  diagram: Diagram,
  tableNames: Set<string>
): LineageIssue[] {
  const issues: LineageIssue[] = [];
  const add = (issue: Omit<LineageIssue, 'lineage'>): void => {
    issues.push({ lineage: lineage.name, ...issue });
  };

  // --- Duplicates and name conflicts ---
  const numbers = new Set<number>();
  const names = new Set<string>();
  for (const p of lineage.processes) {
    if (numbers.has(p.no)) {
      add({
        code: 'LINEAGE_DUPLICATE',
        severity: 'error',
        process: p.no,
        message: `同じ番号の Process が2つ以上あります: ${p.no}`,
      });
    }
    numbers.add(p.no);
    if (p.name !== undefined) {
      if (names.has(p.name)) {
        add({
          code: 'LINEAGE_DUPLICATE',
          severity: 'error',
          process: p.no,
          message: `同じ名前の工程が2つ以上あります: ${p.name}`,
        });
      }
      names.add(p.name);
      if (tableNames.has(p.name)) {
        add({
          code: 'LINEAGE_NAME_CONFLICT',
          severity: 'error',
          process: p.no,
          message: `工程の名前が表の名前と同じです: ${p.name}`,
        });
      }
    }
  }

  // --- Flow (Process 0) ---
  const edges =
    lineage.flow ??
    (lineage.processes.length === 1
      ? [{ from: lineage.processes[0].no, to: lineage.name }]
      : undefined);

  if (edges === undefined) {
    if (lineage.processes.length >= 2) {
      add({
        code: 'LINEAGE_FLOW_OMITTED',
        severity: 'error',
        message:
          '工程が2つ以上あるので、Process 0 に加工の順序を書いてください',
      });
    }
  } else {
    // Unknown nodes: a number without a Process block, or a table name other
    // than the built table (the source tables are not written in Process 0).
    for (const edge of edges) {
      for (const [node, side] of [
        [edge.from, 'from'],
        [edge.to, 'to'],
      ] as const) {
        if (typeof node === 'number') {
          if (!numbers.has(node)) {
            add({
              code: 'LINEAGE_FLOW_UNKNOWN',
              severity: 'error',
              message: `Process 0 に、ブロックの無い工程の番号があります: ${node}`,
            });
          }
        } else if (node !== lineage.name || side === 'from') {
          add({
            code: 'LINEAGE_FLOW_UNKNOWN',
            severity: 'error',
            message:
              node === lineage.name
                ? `作られる表（${node}）は矢印の右にだけ書きます`
                : `Process 0 には、作られる表（${lineage.name}）以外の表は書きません: ${node}`,
          });
        }
      }
    }

    // Exactly one arrow into the built table.
    const targetEdges = edges.filter((e) => e.to === lineage.name);
    if (targetEdges.length !== 1) {
      add({
        code: 'LINEAGE_FLOW_TARGET',
        severity: 'error',
        message: `作られる表（${lineage.name}）への矢印は1本だけ書きます（今は${targetEdges.length}本）`,
      });
    }

    // No cycle among process numbers.
    const next = new Map<number, number[]>();
    for (const e of edges) {
      if (typeof e.from === 'number' && typeof e.to === 'number') {
        next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
      }
    }
    if (hasCycle(next)) {
      add({
        code: 'LINEAGE_FLOW_CYCLE',
        severity: 'error',
        message: 'Process 0 の矢印が輪になっています',
      });
    }

    // Every process appears in the flow.
    const inFlow = new Set<number | string>();
    for (const e of edges) {
      inFlow.add(e.from);
      inFlow.add(e.to);
    }
    for (const p of lineage.processes) {
      if (!inFlow.has(p.no)) {
        add({
          code: 'LINEAGE_PROCESS_NOT_IN_FLOW',
          severity: 'error',
          process: p.no,
          message: `Process ${p.no} が Process 0 に出てきません`,
        });
      }
    }

    // A process that uses another process's result must be reachable from it.
    const byName = new Map<string, LineageProcess>();
    for (const p of lineage.processes) {
      if (p.name !== undefined) byName.set(p.name, p);
    }
    for (const p of lineage.processes) {
      for (const used of referencedSources(p)) {
        const q = byName.get(used);
        if (q === undefined || q === p) continue;
        if (!reaches(next, q.no, p.no)) {
          add({
            code: 'LINEAGE_FLOW_MISSING',
            severity: 'warning',
            process: p.no,
            message: `Process ${p.no} は工程 ${used}（Process ${q.no}）の結果を使っていますが、Process 0 で ${q.no} から ${p.no} へ辿れません`,
          });
        }
      }
    }
  }

  // --- Join kind and intent (note) ---
  for (const p of lineage.processes) {
    if (!p.note) {
      add({
        code: 'LINEAGE_NOTE_MISSING',
        severity: 'warning',
        process: p.no,
        message: `Process ${p.no} に、工程の意図（Note:）がありません`,
      });
    }
    for (const j of p.joins) {
      if (j.kind === undefined) {
        add({
          code: 'LINEAGE_JOIN_KIND_MISSING',
          severity: 'warning',
          process: p.no,
          message: `結合 ${j.left}, ${j.right} に種類（inner・left など）がありません`,
        });
      }
      if (!j.note) {
        add({
          code: 'LINEAGE_NOTE_MISSING',
          severity: 'warning',
          process: p.no,
          message: `結合 ${j.left}, ${j.right} に、結合の意図（note:）がありません`,
        });
      }
    }
    for (const c of p.columns) {
      if (c.transform !== undefined && !c.note) {
        add({
          code: 'LINEAGE_NOTE_MISSING',
          severity: 'warning',
          process: p.no,
          column: c.name,
          message: `列 ${c.name}（${c.transform}）に、加工の意図（note:）がありません`,
        });
      }
    }
  }

  // --- The built table ---
  const table = diagram.tables.find((t) => t.name === lineage.name);
  if (table === undefined) {
    add({
      code: 'LINEAGE_TARGET_TABLE_MISSING',
      severity: 'warning',
      message: `作られる表と同じ名前の Table がありません: ${lineage.name}`,
    });
  } else if (edges !== undefined) {
    const last = edges.filter((e) => e.to === lineage.name);
    if (last.length === 1 && typeof last[0].from === 'number') {
      const lastNo = last[0].from;
      const process = lineage.processes.find((p) => p.no === lastNo);
      if (process) {
        const built = new Set(process.columns.map((c) => c.name));
        const defined = new Set(table.columns.map((c) => c.name));
        const missing = [...defined].filter((n) => !built.has(n));
        const extra = [...built].filter((n) => !defined.has(n));
        if (missing.length > 0 || extra.length > 0) {
          const parts: string[] = [];
          if (missing.length > 0) parts.push(`工程に無い列: ${missing.join(', ')}`);
          if (extra.length > 0) parts.push(`Table に無い列: ${extra.join(', ')}`);
          add({
            code: 'LINEAGE_TARGET_COLUMNS',
            severity: 'warning',
            process: process.no,
            message: `Process ${process.no} の列と Table ${table.name} の列が一致しません（${parts.join('／')}）`,
          });
        }
      }
    }
  }

  return issues;
}

/** Source names (tables or processes) that a process reads. */
function referencedSources(p: LineageProcess): Set<string> {
  const used = new Set<string>();
  for (const j of p.joins) {
    used.add(j.left);
    used.add(j.right);
    for (const k of j.keys) {
      used.add(k.left.source);
      used.add(k.right.source);
    }
  }
  for (const c of p.columns) {
    for (const s of c.sources) {
      if (s.kind !== 'constant') used.add(s.source);
    }
  }
  return used;
}

function reaches(next: Map<number, number[]>, from: number, to: number): boolean {
  const stack = [from];
  const visited = new Set<number>();
  while (stack.length > 0) {
    const n = stack.pop() as number;
    if (n === to) return true;
    if (visited.has(n)) continue;
    visited.add(n);
    stack.push(...(next.get(n) ?? []));
  }
  return false;
}

function hasCycle(next: Map<number, number[]>): boolean {
  const state = new Map<number, 'visiting' | 'done'>();
  const visit = (n: number): boolean => {
    const s = state.get(n);
    if (s === 'visiting') return true;
    if (s === 'done') return false;
    state.set(n, 'visiting');
    for (const m of next.get(n) ?? []) {
      if (visit(m)) return true;
    }
    state.set(n, 'done');
    return false;
  };
  for (const n of next.keys()) {
    if (visit(n)) return true;
  }
  return false;
}

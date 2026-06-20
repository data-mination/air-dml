/**
 * Triple-quoted (heredoc) Note + BOM handling tests
 *
 * Regression tests for: Project `Note: '''...'''` blocks were dropped on import
 * (lexer treated `'''` as an empty single-quoted string), and files prefixed
 * with a UTF-8 BOM failed to parse.
 */

import { describe, it, expect } from 'vitest';
import { parseAirDML, exportToAirDML } from '../src/parser';
import { Lexer } from '../src/parser/new/lexer';
import { Parser } from '../src/parser/new/parser';

function parseRaw(source: string) {
  return new Parser(new Lexer(source).tokenize()).parse();
}

describe('Triple-quoted (heredoc) Note', () => {
  it('captures a multi-line Project Note written with triple single quotes', () => {
    const src = `Project "P" {
  database_type: 'mssql'
  Note: '''
  【業務概要】テスト業務。
  【主要エンティティ】顧客 / 取引。
  '''
}
Table T {
  id int [pk]
}`;
    const d = parseAirDML(src);
    expect(d.note).toBe('【業務概要】テスト業務。\n【主要エンティティ】顧客 / 取引。');
  });

  it('supports triple double quotes as well', () => {
    const src = `Project "P" {
  Note: """
  line1
  line2
  """
}
Table T { id int }`;
    const d = parseAirDML(src);
    expect(d.note).toBe('line1\nline2');
  });

  it('preserves relative indentation inside the block', () => {
    const src = `Project "P" {
  Note: '''
  parent
    child
  '''
}
Table T { id int }`;
    const d = parseAirDML(src);
    expect(d.note).toBe('parent\n  child');
  });

  it('still parses single- and double-quoted notes', () => {
    expect(parseAirDML(`Project "P" { Note: "hi" }\nTable T { id int }`).note).toBe('hi');
    expect(parseAirDML(`Project "P" { Note: 'yo' }\nTable T { id int }`).note).toBe('yo');
  });

  it('round-trips a multi-line Project Note through export', () => {
    const src = `Project "P" {
  database_type: 'mssql'
  Note: '''
  【業務概要】テスト業務。
  【データ系譜】raw→dwh→mart。
  '''
}
Table T { id int [pk] }`;
    const note = parseAirDML(src).note;
    const exported = exportToAirDML(parseAirDML(src));
    expect(exported).toContain("Note: '''");
    // Re-import the exported text and confirm the note is identical.
    expect(parseAirDML(exported).note).toBe(note);
  });
});

describe('Unclosed table error recovery', () => {
  it('recovers from an unclosed table and still parses the next table', () => {
    const { ast, errors } = parseRaw(`
      Table invalid {

      Table valid {
        id serial
      }
    `);
    // The following table must not be silently swallowed.
    expect(ast.tables.find((t) => t.name === 'valid')).toBeDefined();
    // And an error must be reported (instead of failing silently).
    expect(errors.length).toBeGreaterThan(0);
  });

  it('still allows a top-level keyword as a column name', () => {
    const { ast, errors } = parseRaw(`
      Table t {
        project text [not null]
        table varchar(10)
        ref int
      }
    `);
    expect(errors).toHaveLength(0);
    const cols = ast.tables[0].columns.map((c) => c.name);
    expect(cols).toEqual(['project', 'table', 'ref']);
  });
});

describe('Reserved word as column name', () => {
  it('allows constraint keywords (obsolete/hidden/values/default) as column names', () => {
    const src = `Table t {
  OBSOLETE nvarchar(10) [alias: "無効"]
  hidden int
  values text
  default int
}`;
    const d = parseAirDML(src);
    const cols = d.tables[0].columns.map((c) => c.name);
    expect(cols).toEqual(['OBSOLETE', 'hidden', 'values', 'default']);
    expect(d.tables[0].columns[0].type).toBe('nvarchar');
    expect(d.tables[0].columns[0].typeParams).toBe('10');
  });

  it('reports no parse error for a column literally named OBSOLETE', () => {
    const { ast, errors } = parseRaw(`Table t {\n  OBSOLETE nvarchar(10) [alias: "x"]\n}`);
    expect(errors).toHaveLength(0);
    expect(ast.tables[0].columns[0].name).toBe('OBSOLETE');
  });
});

describe('BOM handling', () => {
  it('parses a source prefixed with a UTF-8 BOM', () => {
    const src = '﻿' + `Project "P" {\n  Note: "ok"\n}\nTable T { id int [pk] }`;
    const d = parseAirDML(src);
    expect(d.note).toBe('ok');
    expect(d.tables).toHaveLength(1);
    expect(d.tables[0].name).toBe('T');
  });
});

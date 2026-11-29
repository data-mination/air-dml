#!/usr/bin/env node
/**
 * ESM スモークテスト
 *
 * `npm pack` した実パッケージを一時ディレクトリにインストールし、
 * パッケージ名で import して素の Node ESM から使えることを検証する。
 *
 * これにより以下を同時に検証する:
 *   - package.json の `exports` が公開APIへ正しく解決されること
 *   - `files` に必要なファイルが同梱されていること
 *   - ビルド成果物の相対 import が Node ESM で解決できること（拡張子の付与漏れ）
 *
 * vitest のテストは src/ を直接 import するため dist/ を一切検証できない。
 * v2.2.0 で修正した ERR_UNSUPPORTED_DIR_IMPORT はこの隙間をすり抜けていた。
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 一時プロジェクト側で実行される検証本体 */
const CHECK_SCRIPT = `
import assert from 'node:assert/strict';
import * as airDml from 'air-dml';

const REQUIRED_EXPORTS = [
  'parseAirDML',
  'parseAirDMLSafe',
  'exportToAirDML',
  'ParseError',
  'LexerError',
  'getDataTypesForDatabase',
  'getMergedDataTypes',
  'DATABASE_TYPES',
  'lintLineages',
  'parseAirDMLFiles',
];

for (const name of REQUIRED_EXPORTS) {
  assert.ok(name in airDml, \`公開APIに \${name} が含まれていません\`);
  assert.notEqual(airDml[name], undefined, \`\${name} が undefined です\`);
}
console.log('  ✓ 公開API ' + REQUIRED_EXPORTS.length + ' 件を確認');

const SAMPLE = [
  'Table users {',
  '  id serial [pk]',
  '  name varchar(100)',
  '}',
].join('\\n');

// parseAirDMLSafe: 正常系
const ok = airDml.parseAirDMLSafe(SAMPLE);
assert.equal(ok.success, true, 'parseAirDMLSafe が正常な入力で success:false を返しました');
assert.equal(ok.diagram.tables[0].name, 'users');
assert.equal(ok.diagram.tables[0].columns.length, 2);
console.log('  ✓ parseAirDMLSafe 正常系');

// parseAirDMLSafe: 異常系（throw せず success:false を返すこと）
const ng = airDml.parseAirDMLSafe('@@@ ???');
assert.equal(ng.success, false, 'parseAirDMLSafe が不正な入力で success:true を返しました');
assert.ok(ng.error, 'parseAirDMLSafe の失敗時に error がありません');
console.log('  ✓ parseAirDMLSafe 異常系（throw しない）');

// parseAirDML: 異常系では throw すること（Safe版との対比）
assert.throws(() => airDml.parseAirDML('@@@ ???'));
console.log('  ✓ parseAirDML は不正な入力で throw する');

// ラウンドトリップ
const exported = airDml.exportToAirDML(ok.diagram);
assert.ok(exported.includes('Table users'), 'exportToAirDML の出力が不正です');
assert.equal(airDml.parseAirDMLSafe(exported).success, true);
console.log('  ✓ exportToAirDML ラウンドトリップ');

// Lineage（T-002）: 解析・書き出し・検査
const LINEAGE = [
  'Table t {',
  '  id int [pk]',
  '}',
  'Lineage t {',
  '  Process 1 {',
  '    id <- s.id [pk]',
  '    Note: "n"',
  '  }',
  '}',
].join('\\n');
const lin = airDml.parseAirDMLSafe(LINEAGE);
assert.equal(lin.success, true, 'Lineage を含む文書の解析に失敗しました');
assert.equal(lin.diagram.lineages[0].processes[0].columns[0].sources[0].source, 's');
assert.deepEqual(airDml.lintLineages(lin.diagram), []);
assert.equal(
  airDml.parseAirDMLSafe(airDml.exportToAirDML(lin.diagram)).diagram.lineages.length,
  1
);
console.log('  ✓ Lineage の解析・書き出し・検査');

// 複数のファイル（T-006）: ファイル名の接頭辞で選んで合わせ、別のファイルの表を指す
const files = airDml.parseAirDMLFiles([
  { name: 'p.a.aml', text: 'Project "p" {}\\nTable a {\\n  id int [pk]\\n}' },
  { name: 'p.b.aml', text: 'Table b {\\n  a_id int\\n}\\nRef: b.a_id > a.id' },
]);
assert.equal(files.success, true, 'parseAirDMLFiles が失敗しました');
assert.equal(files.diagram.project, 'p');
assert.deepEqual(files.diagram.tables.map((t) => t.name), ['a', 'b']);
assert.equal(files.diagram.tables[1].columns[0].fk, true);
assert.equal(files.warnings, undefined);
console.log('  ✓ parseAirDMLFiles で複数のファイルを合わせる');

// エラークラスが instanceof 判定に使えること
assert.equal(typeof airDml.ParseError, 'function');
assert.equal(typeof airDml.LexerError, 'function');
assert.ok(airDml.ParseError.prototype instanceof Error);
assert.ok(airDml.LexerError.prototype instanceof Error);
console.log('  ✓ ParseError / LexerError が Error のサブクラス');

// データ型ヘルパ
assert.ok(airDml.getDataTypesForDatabase('PostgreSQL').length > 0);
assert.ok(Array.isArray(airDml.DATABASE_TYPES) || typeof airDml.DATABASE_TYPES === 'object');
console.log('  ✓ データ型ヘルパ');
`;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

if (!existsSync(join(repoRoot, 'dist', 'index.js'))) {
  console.error('✖ dist/ がありません。先に `npm run build` を実行してください。');
  process.exit(1);
}

const workDir = mkdtempSync(join(tmpdir(), 'air-dml-smoke-'));

try {
  console.log('→ npm pack でパッケージを生成');
  const packOutput = run('npm', ['pack', '--pack-destination', workDir, '--loglevel', 'error'], repoRoot);
  const tarball = join(workDir, packOutput.trim().split('\n').pop().trim());

  console.log('→ 一時プロジェクトにインストール');
  const consumerDir = join(workDir, 'consumer');
  mkdirSync(consumerDir);
  writeFileSync(
    join(consumerDir, 'package.json'),
    JSON.stringify(
      { name: 'air-dml-smoke-consumer', version: '1.0.0', private: true, type: 'module' },
      null,
      2
    )
  );
  run('npm', ['install', tarball, '--no-audit', '--no-fund', '--loglevel', 'error'], consumerDir);

  writeFileSync(join(consumerDir, 'check.mjs'), CHECK_SCRIPT);

  console.log('→ パッケージ名で import して検証');
  process.stdout.write(run('node', ['check.mjs'], consumerDir));

  console.log('✔ ESM スモークテスト成功');
} finally {
  rmSync(workDir, { recursive: true, force: true });
}

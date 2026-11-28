# T-004: 解析の警告で位置が2回出るのを直し、`repository.url` を npm の形にする（2.3.1）

| 項目 | 値 |
|---|---|
| チケットID | T-004 |
| Issue | #6 |
| 種別 | fix |
| ドメイン | data |
| 起票日 | 2026-11-28 |

## 背景・目的

- `parseAirDMLSafe` の `warnings` で、位置が2回出る（`[4:1] [4:1] 予期しないトークンです: 'x'`）。`ParseError` の文がもともと `[行:列]` で始まっているのに、`warnings` を作るとき（`src/parser/new/index.ts`）にもう一度付けているため。
- `package.json` の `repository.url` が `https://…` の形で、npm の公開のたびに「`git+https://…` に直した」と警告が出る。

## やること

1. `src/parser/new/index.ts` の `warnings` を、`ParseError` の文をそのまま使う形にする（位置は1回だけ）。`error`（解析が失敗したとき）の文は変えない。
2. `package.json` の `repository.url` を `git+https://github.com/data-mination/air-dml.git` にする（`npm pkg fix` が変える1行だけ）。
3. 版を 2.3.1 にする（`package.json`・`package-lock.json`）。`CHANGELOG.md` に 2.3.1 を足す。T-003（#5）で直した仕様書と README も、この版の変更として書く。
4. 単体テストを1件足す（警告の位置が1回だけであること）。位置が2回付いた文を期待値にしていた既存のテスト3件は、1回の形に直す。

## 決めたこと（2026-11-28）

1. 警告の直しと `repository.url` の直しを、1つのチケット・1つの版（2.3.1）にまとめる。
2. 公開は、T-003（#5）とこのチケットの両方をマージした後に、2.3.1 として1回だけ行う。

## 受入条件

- [x] `parseAirDMLSafe` の `warnings` の各要素が、`[行:列] ` で1回だけ始まる（`tests/lineage.test.ts` の「警告の位置は1回だけ付く」）。
- [x] `package.json` の `repository.url` が `git+https://github.com/data-mination/air-dml.git` で、`npm pkg fix` をもう一度かけても `package.json` が変わらない。
- [x] `package.json`・`package-lock.json` の版が 2.3.1 で、`CHANGELOG.md` に 2.3.1 がある。
- [x] `npm pack --dry-run` に入るファイルの一覧が `main` と同じ。
- [x] このPRの差分は、`src/parser/new/index.ts`・`tests/lineage.test.ts`・`package.json`・`package-lock.json`・`CHANGELOG.md`・この SPEC だけである。

## 影響範囲

- 破壊的操作: なし。
- 公開の型・書き出しの形: 変わらない。`warnings` の文字列の形だけが変わる（位置の重複が消える）。
- npm: 2.3.1 として公開する（マージ後、リリースを作る）。取り消しにくいので、公開の前に承認を得る。
- 依存している製品: `warnings` の文字列の形に頼っている所は無い。Mode-human のテストは `parseAirDMLSafe` の `warnings` を読むが、警告が無いこと（`undefined`）だけを確かめている。Mode-ai は `parseAirDMLSafe` を使っていない。

## 確認の記録

- 2026-11-28 型チェック（`tsc --noEmit`）は終了コード0。
- 2026-11-28 vitest 181件合格（`main` は180件。足した1件のほか、位置が2回付いた文を期待値にしていた3件を1回の形に直した）。直しを外すと、足したテストが落ちることも確かめた。
- 2026-11-28 `npm run build`・`npm run test:esm` は成功。ビルドした成果物で、警告が `[4:1] 予期しないトークンです: 'x'` の形になることを確かめた。
- 2026-11-28 `npm pack --dry-run` に入るファイル47個の一覧が `main` と同じ。`npm pkg fix` をもう一度かけても `package.json` は変わらない。

## メモ・判断の記録

- 2026-11-28 起票。
- 2026-11-28 「影響範囲」の依存している製品の行を、事実に合わせて直した（Mode-human のテストは `parseAirDMLSafe` を使っているが、`warnings` が無いことだけを確かめている）。
- 2026-11-28 `CHANGELOG.md` の 2.3.1 には #7（T-003）の文書の変更も書いているので、#7 を先にマージする。

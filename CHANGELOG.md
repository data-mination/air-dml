# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.4.0] - 2026-11-29

### Added
- **`parseAirDMLFiles(files, options?)`**: 複数の .aml ファイルを、ファイル名の接頭辞が
  同じものだけ1つの `Diagram` にまとめて読む。構文は足していない。
  `files` は `{ name, text }` の並び（並びの順がファイルの順）。返す形は `ParseResult`。
  - 接頭辞は、ファイル名（最後の `/` か `\` より後ろ）の最初の `.` より前の部分
    （`sales.customers.aml`・`sales.aml` はどちらも `sales`）。大文字と小文字を区別する。
  - `options.project` を指定したら、接頭辞がそれと同じファイルだけを読む。接頭辞の違うファイルは
    読まずに、警告にする。省いたら、すべてのファイルの接頭辞が同じでなければ誤り。
  - `Project` を書いていないファイルも合わせる。`Diagram` の `project` は、最初に `Project` を
    書いたファイルの名前（どこにも無ければ接頭辞）。`Project` の名前が接頭辞と違えば警告にする。
  - 表はファイルの順に並べる。同じ名前の表が2つのファイルにあれば誤り。
  - `Ref`・`Area`・`Lineage` は、別のファイルの表を指せる（`Lineage` だけのファイルも置ける）。
  - 同じ名前の `Area` は1つに合わせ、表と `CommonColumns` をファイルの順に足す。
    属性の食い違いは、先に書いたものを使って警告する。`Project` の `database_type`・`Note` も同じ。
  - 警告と、読めないファイルの誤りは、ファイルの名前で始まる（ファイルが1つのときも）。
    同じ名前の表の誤りと接頭辞の誤りは、本文にファイルの名前を含む。
- 型 `AirDMLFile`・`ParseAirDMLFilesOptions` を公開。

### Documentation
- `SPECIFICATION.md` に 2.7「複数のファイル」を書いた（ファイル名の付け方・合わせ方・誤りと警告・分け方の例）。

## [2.3.1] - 2026-11-28

### Fixed
- 解析の警告（`parseAirDMLSafe` の `warnings`）で、位置が2回付いていた
  （`[4:1] [4:1] …`）のを、1回だけにした（`[4:1] …`）。
- `package.json` の `repository.url` を、npm の正規の形
  （`git+https://github.com/data-mination/air-dml.git`）にした。

### Documentation
- `SPECIFICATION.md` 2.6 と README に、`Join` の結合の順と、結合の種類の向きを書いた。

## [2.3.0] - 2026-11-28

### Added
- **`Lineage` ブロック**: 1つの表がどの表から、どんな加工を経て作られたか（リネージ）を書く。
  `Process 0` の加工の順序（`1 -> 2 -> 表`）・`Process`（工程）・`Join`（結合）・
  `列 <- 元`（列の由来）・加工の種類・`note:`（意図）・`expr:`（任意の式）を持つ。
  解析の結果は `Diagram.lineages`（`Lineage` が無い文書ではキーを作らない）。
  `exportToAirDML` で書き出せる（往復）。仕様は `SPECIFICATION.md` の 2.6。
- **`lintLineages`**: `Lineage` の検査（12種類。順序の輪・作られる表への矢印・
  意図の書き漏れなど）。`code`・重さ（error／warning）・Lineage・工程・列を返す。
- 型 `Lineage`・`LineageProcess`・`LineageJoin`・`LineageColumn` ほかを公開。

### Changed
- 字句に `<-`・`->`・`=` を足した。`Lineage` の外に書くと、そのブロックだけが落ち、
  警告が出る（これまでは `=` で文書全体の解析が失敗していた）。予約語は増やしていない。
- 2.3.0 より古いパーサーは、`Lineage` を含む文書を読めない。

## [2.2.0] - 2026-08-27

### Fixed
- **Node.js の ESM からパッケージを import できなかった問題**: ビルド成果物 (`dist/`) の
  相対 import に拡張子が付いておらず、`"type": "module"` のパッケージとして Node が
  解決できなかった（`ERR_UNSUPPORTED_DIR_IMPORT`）。バンドラ（Vite/webpack 等）経由では
  解決できていたため露見していなかった。
  - `tsconfig.json` を `module`/`moduleResolution: NodeNext` に変更
  - `src/` の相対 import 23 箇所に `.js` / `/index.js` を付与
  - これにより素の Node ESM から `import { ... } from 'air-dml'` が動作する

### Added
- **`parseAirDMLSafe` を公開**: 実装は以前から存在したがパッケージの `exports` から
  参照できなかった。例外を投げず `ParseResult` を返すため、外部入力のパースに適する。
- **`ParseError` / `LexerError` を公開**: `parseAirDMLSafe` の失敗を `instanceof` で
  種別判定できるようにするため。いずれも `Error` のサブクラス。

### Removed
- `package.json` の `exports` から誤った `"require": "./dist/index.js"` 条件を削除。
  ESM ファイルを CommonJS 向けに指しており、Node 18/20 の `require()` からは必ず失敗していた。
  今後は `ERR_PACKAGE_PATH_NOT_EXPORTED` という原因の分かるエラーになる。

### Internal
- `npm pack` した実パッケージを一時プロジェクトにインストールして `import` を検証する
  ESM スモークテスト (`npm run test:esm`) を追加し、publish ワークフローに組み込んだ。
  従来のテストは `src/` を直接 import していたため `dist/` を一切検証できていなかった。

---

## [2.1.15] - 2026-05-10

### Added
- **`obsolete` カラム属性**: 設計上存在するが廃止・実運用未使用のカラムを示すフラグ
  ```airdml
  old_column varchar(50) [obsolete, alias: "旧カラム名"]
  ```
  - `hidden` との違い: `hidden` は技術的管理カラム（MANDTなど）の非表示、`obsolete` は論理的廃止
  - `exportToAirDML` で `[obsolete]` として出力
  - `Column` インターフェースに `obsolete?: boolean` を追加

---

## [2.1.14] - 2026-05-10

### Changed
- SPECIFICATION.md: `swap_edge` の説明から「Mode-ai拡張」ラベルを削除

---

## [2.1.13] - 2026-05-10

### Changed
- コードフェンスの言語識別子を ` ```dbml ` → ` ```airdml ` に統一（README・SPECIFICATION.md 計18箇所）

---

## [2.1.12] - 2026-05-10

### Changed
- NOTICE: `@dbml/core`（Holistics）の帰属表示を削除（v2.0でゼロ依存化済みのため）
- README: 「extends DBML」「Based on @dbml/core」の記述を削除、DBML比較表を削除
- SPECIFICATION.md: DBMLへの言及を削除（origin説明・4.2互換性セクション・6章のvs DBML）

---

## [2.1.11] - 2026-05-10

### Changed
- SPECIFICATION.md を v2.1.11 に同期
  - ヘッダーのバージョン・日付を更新
  - `values:` / `default:` / `hidden:` をカラム制約表・拡張機能一覧・AIクイックリファレンスに追記
  - Snowflake を database_type の選択肢に追加
  - 「Mode-ai独自機能」「Mode-ai拡張」ラベルを削除（AIR-DML標準として記述）
  - バージョン履歴を v2.1.1〜2.1.10 まで追記
  - AI生成例のstatusカラムを `note:` ではなく `values:` 使用に更新
  - サンプルの `database_type: 'PostgreSQL'`（シングルクォート）をダブルクォートに修正
- README.md
  - Quick Start の `database_type: 'PostgreSQL'` をダブルクォートに修正
  - `getDataTypesForDatabase()` を API リファレンスに追加

---

## [2.1.10] - 2026-05-10

### Changed
- README・CHANGELOGをv2.1.9までの全変更内容に合わせて更新
- `values:` / `default:` / `hidden:` の構文をドキュメントに明記
- CLAUDE.mdにnpm publishルール（GitHub pushと必ずセット）を追記

---

## [2.1.9] - 2026-04-25

### Added
- **SAP R/3 名前空間サポート**: レキサーが `/NAMESPACE/FIELDNAME` 形式の識別子を許容
- **`values:` カラム属性**: 区分値（列挙型の選択肢）を定義する正式構文
  ```
  status varchar(1) [values: "1=有効/2=無効/3=削除済"]
  kfrst varchar(1) [alias: "承認ステータス", values: "1=承認済/2=ブロック"]
  ```
  - `key=ラベル` 形式、`/` 区切り
  - `exportToAirDML` でラウンドトリップ保証
- **`default:` カラム属性（再設計）**: デフォルト値をダブルクォートで統一して復活
  ```
  status varchar [default: "active"]
  ```
  - v2.1.0 で削除したシングルクォート版に代わり、ダブルクォート統一で再実装

### Changed
- `Column` インターフェースに `values?: string` と `defaultValue?: string` を追加

---

## [2.1.8] - 2026-04-02

### Added
- **`hidden` カラム属性**: カラムをキャンバス非表示にするフラグ
  ```
  MANDT varchar(3) [pk, hidden, alias: "クライアント"]
  ```
  - `exportToAirDML` で `[hidden]` として出力
  - `Column` インターフェースに `hidden?: boolean` を追加

---

## [2.1.7] - 2026-04-02

### Fixed
- 属性キーワード（`alias`, `note`, `pos_x` 等）をカラム名として使用可能に修正
  - 既存スキーマでの属性名と同名カラムとの互換性向上

---

## [2.1.6] - 2026-03-30

### Fixed
- トップレベル予約語（`project`, `table`, `ref`, `area`）をテーブル内のカラム名として使用可能に修正

---

## [2.1.5] - 2026-03-30

### Fixed
- スペースを含む型名（`timestamp with time zone`, `character varying` 等）を
  `exportToAirDML` 出力時にクォートして正しく再パース可能に修正

---

## [2.1.4] - 2026-03-29

### Added
- PostgreSQL に SQL 標準型名を追加:
  `character varying`, `character`, `time with time zone`,
  `time without time zone`, `timestamp without time zone`, `macaddr8`
  - `information_schema` が返す型名をそのまま利用可能に

---

## [2.1.3] - 2026-03-28

### Added
- 全 8 データベースの型リストを大幅拡充:
  - PostgreSQL: +14 型（interval, money, inet, cidr, tsvector, xml 等）
  - MySQL: +5 型（binary, varbinary, bit, integer, year）
  - Oracle: +4 型（binary_float, binary_double, integer, varchar）
  - SQL Server: +3 型（json, rowversion, vector）
  - SQLite: +7 型（boolean, date, datetime, decimal, double, float, varchar）
  - BigQuery: +1 型（range）
  - Redshift: +5 型（geography, hllsketch, super, timetz, varbyte）
  - Snowflake: +2 型（map, vector）

---

## [2.1.2] - 2026-03-27

### Added
- **Snowflake** データベース型のサポートを追加
  - `getDataTypesForDatabase('Snowflake')` が利用可能に

---

## [2.1.1] - 2026-01-28

### Fixed
- `exportToAirDML` 出力先頭の冗長なコメント行を削除

---

## [2.1.0] - 2025-01-11

### Removed
- **`default` カラム属性を削除**
  - `default: '値'` 構文をパーサーから完全に削除
  - 理由: シングルクォートとダブルクォートの混在による一貫性の問題
  - `alias` と `note` はダブルクォート使用、`default` はシングルクォート使用という不整合があった
  - デフォルト値の指定は実用上の必要性が低いと判断

### Changed
- トークナイザー: `default` キーワードを削除
- パーサー: `default` パース処理を削除
- AST: `ColumnNode.default` プロパティを削除
- 型定義: `Column.default` プロパティを削除
- トランスフォーマー: `default` 出力処理を削除

---

## [2.0.0] - 2025-01-10

### Added
- **Area（エリア）構文**
  ```
  Area "エリア名" {
    color: "#FF5733"
    note: "エリアの説明"
    database: "PostgreSQL"

    CommonColumns {
      created_at timestamp [not null]
      updated_at timestamp
    }

    Table table1
    Table table2
  }
  ```

- **CommonColumns（共通カラム）構文**
  - Area 内でテーブル間の共通カラムを定義可能
  - エリア内の全テーブルに自動適用

- **リレーション推論機能**
  - `_id` サフィックスを持つカラムから自動的にリレーションを推論
  - 例: `customer_id` → `customers.id` へのリレーション

### Changed
- DBML との互換性を維持しながら AIR-DML 独自拡張を追加
- パーサーアーキテクチャを拡張構文対応に刷新

---

## [1.0.0] - 2025-01-05

### Added
- 初回リリース
- DBML 互換パーサー
- 基本構文サポート:
  - `Project` 定義
  - `Table` 定義
  - カラム属性: `pk`, `fk`, `unique`, `not null`, `increment`
  - `alias` と `note` 属性
  - `Ref` リレーション定義
- TypeScript 型定義
- ゼロ依存（Zero Dependencies）
- ESM / CommonJS 両対応

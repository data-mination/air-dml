# T-002: 表の作られ方（リネージ）を書く `Lineage` ブロックを足す

| 項目 | 値 |
|---|---|
| チケットID | T-002 |
| Issue | #3 |
| 種別 | feat |
| ドメイン | data |
| 起票日 | 2026-11-28 |

## 背景・目的

- AIR-DML は、表と列と関連（Ref）は書けるが、**ある表がどの表から、どんな加工を経て作られたか**（リネージ）は書けない。DWH や MART の表を初めて読む人は、作られ方が分からないと、列の意味も、件数が合わない理由も分からない。
- 新しいトップレベルのブロック `Lineage` を足し、**1つの表の作られ方**を、工程の順序・結合・列の由来・加工の種類と意図で書けるようにする。
- AIR-DML は手続き（SQL）の写しではなく、**加工の意味と設計の意図を残す言語**である。`Lineage` でも主役は意図の一文（`Note:`・`note:`）で、式（`expr:`）は任意の補足にとどめる。
- 利用側のアプリ（Mode-ai ほか）は、このパッケージの新しい版を取り込んでから、リネージの図示に追随する。順番は「AIR-DML を先に拡張し、図示は後から追う」。

## やること

### 1. 構文

例は付録 A（MART。工程が3つ）と付録 B（DWH。工程が1つ）。

```
Lineage <作られる表> [alias: "…"] {
  Note: "…"                                   // 任意。ブロック全体の意図

  Process 0 {                                 // 加工の順序。工程が1つだけなら省いてよい
    1 -> 3
    2 -> 3
    3 -> <作られる表>
  }

  Process <番号> [<名前>] [alias: "…"] {
    Join <A>, <B> [<結合の種類>, note: "…"] {  // 0個以上
      <A>.<列> = <B>.<列>                      // 1組以上（cross のときは { } ごと省く）
    }
    <作られる列> <- <元>[, <元> …] [<属性>, …]  // 1行以上
    Note: "…"                                 // 任意。工程の意図
  }
}
```

| 要素 | 決まり |
|---|---|
| `Lineage <作られる表>` | トップレベルに置く。名前の書き方は `Table` の名前と同じ（`.` を含む名前は `"…"` で囲む）。1つの文書の中で、同じ名前の `Lineage` は1つだけ |
| `Process 0 { … }` | 加工の順序。`<番号> -> <番号>` を並べる（`1 -> 2 -> 4` のように続けてもよい）。最後の工程から `<作られる表>` へ矢印を1本書く。元の表は書かない。工程が1つだけのときは省いてよく、`1 -> <作られる表>` とみなす |
| `Process <番号>` | 番号は1以上の整数。`<名前>` は任意で、ほかの工程から結果の列を参照するとき（`imp.campaign_id`）に付ける |
| `Join <A>, <B> [<種類>]` | `<A>`・`<B>` は表の名前か工程の名前。種類は `inner`・`left`・`right`・`full`・`cross` のどれか。キーは `<A>.<列> = <B>.<列>` を1行に1組 |
| `<作られる列> <- <元>, …` | `<元>` は3通り。`<名前>.<列>`（表か工程の列）／`<名前>`（表全体。行を数えるとき）／`"…"`・`'…'`（固定値）。`"…"` の直後に `.` があれば引用符で囲んだ名前として読む（`"raw.events".user_id`）。そのため、引用符の要る名前の表全体（行を数える元）は書けない |
| 列の属性 | `pk`（工程の1行を決める列）、加工の種類（`aggregate`・`cast`・`calc`・`function`・`case`・`coalesce`・`constant` から**1つまで**。書かなければそのまま写す）、`note: "…"`、`` expr: `…` ``（任意の式。中身は検査しない） |
| `Note:` | ブロック全体と工程に書ける。三連クォート（`'''`）の複数行も、ほかのブロックと同じく使える |
| 未知の属性 | ほかのブロックと同じく読み飛ばす（後から属性を足しても、この版のパーサーで読めるようにする） |

### 2. 字句と予約語

- 記号を3つ足す: `<-`・`->`・`=`。今の字句解析器は `=` で文書全体の解析に失敗し、`<-`・`->` は別々の記号（`<` と `-`、`-` と `>`）に分ける。
- **予約語は増やさない。** `Lineage`・`Process`・`Join` と、結合の種類・加工の種類の語は、その位置でだけ語として読む（大文字小文字は区別しない）。同じ語を表や列の名前に使っている既存の文書は、今までどおり読める。工程の中の行は、次の記号で見分ける（`join <- …` は列、`Join a, b …` は結合）。
- `Lineage` の外に `<-`・`->`・`=` が出てきたときの扱いは、下の「決めたこと」の2。

### 3. 解析の結果（公開の型）

`Diagram` に `lineages?: Lineage[]` を足す。**`Lineage` が無い文書では、このキーを作らない**（今の利用側が持っている結果と形を変えない）。

```ts
export interface Lineage {
  name: string;                 // 作られる表の名前
  logicalName?: string;         // alias（Table の alias と同じ扱い）
  note?: string;
  flow?: LineageFlowEdge[];     // Process 0。省いたときは undefined（書き出しでも省く）
  processes: LineageProcess[];  // 書いた順
  leadingComments?: string[];
}
export interface LineageFlowEdge { from: number | string; to: number | string } // 数は工程の番号、文字列は表の名前（正しい形では、矢印の右の作られる表だけ）
export interface LineageProcess {
  no: number;
  name?: string;
  logicalName?: string;
  note?: string;
  joins: LineageJoin[];
  columns: LineageColumn[];
}
export type LineageJoinKind = 'inner' | 'left' | 'right' | 'full' | 'cross';
export interface LineageJoin {
  left: string;
  right: string;
  kind?: LineageJoinKind;       // 書かなければ undefined（検査で知らせる）
  note?: string;
  keys: { left: LineageColumnRef; right: LineageColumnRef }[];
}
export interface LineageColumnRef { source: string; column: string }
export type LineageSource =
  | { kind: 'column'; source: string; column: string }
  | { kind: 'table'; source: string }
  | { kind: 'constant'; value: string };
export type LineageTransform = 'aggregate' | 'cast' | 'calc' | 'function' | 'case' | 'coalesce' | 'constant';
export interface LineageColumn {
  name: string;
  sources: LineageSource[];
  pk?: boolean;
  transform?: LineageTransform;
  note?: string;
  expr?: string;
}
```

- 解析の誤り（`Lineage` の中の構文の誤り）は、今のブロックと同じく `ParseResult.warnings` に入れ、**そのブロックだけを、対応する `}` まで飛ばす**。ほかの `Table`・`Ref`・`Area`・`Lineage` は読む。今の回復の処理は最初の `}` で止まるので、入れ子の `{}` を数えて飛ばす。

### 4. 書き出し（`exportToAirDML`）

- `lineages` があれば、`Area` の後に `Lineage` ブロックとして書き出す。字下げは2つの空白で、付録の形にそろえる。
- 往復: 付録 A・B を解析 → 書き出し → 解析した結果の `lineages` が、最初に解析した結果と一致する。
- `Lineage` の前のコメント（`//`）は `leadingComments` として残して書き出す。`Lineage` の中のコメントは残さない。

### 5. 検査（`lintLineages`）

解析とは別の関数として公開する（下の「決めたこと」の1）。

```ts
export function lintLineages(diagram: Diagram): LineageIssue[];
export interface LineageIssue {
  code: LineageIssueCode;  // 下の表の12個の文字列の和の型
  severity: 'error' | 'warning';
  lineage: string;
  process?: number;
  column?: string;
  message: string;   // 日本語。ほかの警告と同じ言葉づかい
}
```

| code | 重さ | 何を知らせるか |
|---|---|---|
| `LINEAGE_FLOW_CYCLE` | error | `Process 0` の矢印が輪になっている |
| `LINEAGE_FLOW_TARGET` | error | 作られる表への矢印が1本でない |
| `LINEAGE_FLOW_UNKNOWN` | error | 矢印の先や元が、`Process` のブロックの無い番号か、作られる表以外の表の名前。作られる表を矢印の左に書いたときも |
| `LINEAGE_PROCESS_NOT_IN_FLOW` | error | `Process 1`〜`n` のどれかが `Process 0` に出てこない |
| `LINEAGE_FLOW_OMITTED` | error | 工程が2つ以上あるのに `Process 0` が無い |
| `LINEAGE_DUPLICATE` | error | 同じ名前の `Lineage`、同じ番号の `Process`、同じ名前の工程がある |
| `LINEAGE_NAME_CONFLICT` | error | 工程の名前が、文書の中の表の名前と同じ |
| `LINEAGE_FLOW_MISSING` | warning | ある工程がほかの工程の結果を使っているのに、`Process 0` の矢印でその工程から辿れない（途中の工程を経てもよい） |
| `LINEAGE_JOIN_KIND_MISSING` | warning | 結合の種類が書かれていない |
| `LINEAGE_NOTE_MISSING` | warning | 加工の種類がある列・工程・結合に `note:`／`Note:` が無い |
| `LINEAGE_TARGET_TABLE_MISSING` | warning | 作られる表と同じ名前の `Table` が文書に無い |
| `LINEAGE_TARGET_COLUMNS` | warning | 作られる表への矢印を出す工程の列と、その `Table` の列が一致しない（名前の集合で比べる） |

- 列の型や論理名は `Table` に書き、`Lineage` には書かない。
- 次の3つは構文の段階で分かるので、解析を止めずに `ParseResult.warnings` に入れ、最初のものを使う: 加工の種類が2つ以上（`LINEAGE_MULTIPLE_TRANSFORM`）、結合の種類が2つ以上（`LINEAGE_MULTIPLE_JOIN_KIND`）、`Process 0` が2つ（`LINEAGE_DUPLICATE_FLOW`）。

### 6. 文書と版

| パス | 中身 |
|---|---|
| `src/parser/new/*`（字句・構文・変換）・`src/parser/new/index.ts`（書き出し） | 上の1〜4 |
| `src/lineage/lint.ts`（新規）・`src/index.ts` | 上の5。型と `lintLineages` を入口から公開する |
| `src/types/index.ts` | 上の3の型 |
| `tests/lineage.test.ts`（新規） | 下の受入条件のテスト |
| `scripts/smoke-esm.mjs` | npm に入る実際のパッケージから、`lintLineages` と、`Lineage` の解析・書き出し・検査が使えることを確かめる |
| `SPECIFICATION.md` | 「2.6 Lineage（リネージ）」を足す。1.2・4章・5.1 のクイックリファレンス・7章の版の履歴（2.3.0）を直す |
| `README.md`・`CHANGELOG.md` | `Lineage` の短い説明と例、2.3.0 の項 |
| `package.json`・`package-lock.json` | 版を 2.3.0 にする（足すだけの変更なので、版の真ん中を上げる） |

## 決めたこと（2026-11-28）

| # | 項目 | 決まったこと | 採らなかった案 |
|---|---|---|---|
| 1 | 検査の置き場 | **解析とは別の関数 `lintLineages` にし、構造のある結果（code・重さ・場所）を返す**。利用側は、図に印を付けるなどに使える。解析の結果（`ParseResult`）の形は変えない | `ParseResult.warnings` に文字列で混ぜる |
| 2 | `Lineage` の外の `<-`・`->`・`=` | **字句としては文書のどこでも受け、`Lineage` の外では構文の誤りとして、そのブロックだけを飛ばす**（今は文書全体の解析が失敗する。誤った文書が、誤りの箇所を除いて読めるようになる） | `Lineage` の中だけで字句の読み方を切り替える（字句解析器に文脈を持たせる） |
| 3 | 版と出し方 | **2.3.0**。この版より古いパーサーは、`Lineage` を含む文書を読めない（`=` で文書全体が失敗する）。利用側が新しい版を取り込むまで、利用側の画面からは `Lineage` を書き出さない | 2.2.x の範囲で出す |
| 4 | スコープの外 | カーディナリティ・`layer`・`maps_to`・5W2H・`subtype_of` などのほかの拡張と、既存の不具合（Area の `database_type`・`[note]`、`Indexes` と Ref の名前が往復で消える）は、それぞれ別のチケットにする | このチケットに混ぜる |

実装の中で、次の5〜8を決めた。最初に合意した SPEC からの変更なので、マージの前に確認を得る。

| # | 項目 | 決まったこと | 採らなかった案 |
|---|---|---|---|
| 5 | `LineageFlowEdge.from` の型 | **`number \| string`**（最初の SPEC では `number`）。`Process 0` の矢印の左に表の名前を書いた誤りも、解析を止めずに受けて、`LINEAGE_FLOW_UNKNOWN` で知らせるため | `number` のまま、左に名前を書いたら構文の誤りにして `Lineage` ごと落とす |
| 6 | `LINEAGE_FLOW_MISSING` の意味 | **ほかの工程の結果を使う工程へ、`Process 0` の矢印で辿れなければ知らせる**（途中の工程を経てもよい）。最初の SPEC の「その矢印が無ければ」を、辿れるかで判定するとした | 直接の矢印（`Q -> P`）が無ければ知らせる |
| 7 | 構文の段階の警告 | **加工の種類が2つ以上・結合の種類が2つ以上・`Process 0` が2つ、は解析を止めずに `ParseResult.warnings` に入れ、最初のものを使う**（上の5章） | 構文の誤りにして `Lineage` ごと落とす |
| 8 | 固定値と引用符の名前 | **`'…'` も固定値とする。`"…"` の直後に `.` があれば引用符で囲んだ名前として読む**（上の1章）。引用符の要る名前の表全体（行を数える元）は書けない | 固定値を `'…'` だけにする（たたき台の `"JPY"` と合わない） |

## 受入条件

- [x] 付録 A・B を `parseAirDMLSafe` に通すと `success` が真で `warnings` が無く、`diagram.lineages` が `tests/lineage.test.ts` の期待値と一致する。
- [x] 付録 A・B を解析 → `exportToAirDML` → 解析した `lineages` が、最初の解析の結果と一致する（テストがある）。
- [x] `Lineage` を含まない文書の解析の結果に、`lineages` のキーが無い（テストがある）。
- [x] `tokens.ts` の `KEYWORDS` に語を足していない。`lineage`・`process`・`join`・`left`・`cast` などを表や列の名前に使った文書が解析でき、表と列が今までどおり取れる（テストがある）。
- [x] `Lineage` の中に構文の誤りがある文書で、その `Lineage` だけが結果から落ち、前後の `Table`・`Ref` は取れ、`warnings` に誤りの位置が入る（テストがある）。
- [x] 上の5の code のそれぞれについて、その code だけを出すテストがあり、付録 A・B は `lintLineages` で何も出ない。
- [x] 既存のテストファイルの既存のケースを、書き換えも削除もしていない。
- [x] `package.json` の `dependencies` が空のまま（ゼロ依存）。版は 2.3.0。
- [x] `SPECIFICATION.md` に「2.6 Lineage」があり、付録 A・B と同じ例が載っている。7章に 2.3.0 がある。`CHANGELOG.md` に 2.3.0 がある。
- [x] 「決めたこと」の2の振る舞い（`Lineage` の外の `=`）を確かめるテストがある。

## 影響範囲

- 破壊的操作: なし。
- 公開の型: `Diagram` に任意のキーが1つ増え、型と関数が増えるだけ。今のキーの形は変えない。
- 利用側: 新しい版を取り込まなければ影響しない。取り込んだ後も、`Lineage` を含まない文書の結果は変わらない。利用側が `Diagram` を作り直して書き出すと `lineages` が落ちるので、利用側で `Lineage` を扱うときは、このキーを持ち回す必要がある（利用側のチケットで扱う）。
- npm: マージの後、リリースを作って 2.3.0 を公開する。リリースの公開で起動する手順（T-001）を初めて使う。公開に失敗したら、直す PR を出してリリースを作り直す。

## 付録 A: MART（工程が3つ）

```airdml
Lineage mart_campaign_daily [alias: "キャンペーン日次成果を作る"] {
  Note: "日 × キャンペーンの成果をまとめる。表示とコンバージョンは粒度が違うので、それぞれ日 × キャンペーンに揃えてから組み合わせる"

  Process 0 {
    1 -> 3
    2 -> 3
    3 -> mart_campaign_daily
  }

  Process 1 imp [alias: "表示を日 × キャンペーンごとにまとめる"] {
    served_date <- dwh_impression_fact.served_date [pk]
    campaign_id <- dwh_impression_fact.campaign_id [pk]
    impressions <- dwh_impression_fact             [aggregate, note: "表示の回数（行を数える）"]
    clicks      <- dwh_impression_fact.clicked     [aggregate, note: "クリックの有無（0/1）を足して回数にする"]
    cost_yen    <- dwh_impression_fact.cost_yen    [aggregate, note: "その日の費用の合計"]
    Note: "1回の表示を、日 × キャンペーンに束ねる"
  }

  Process 2 conv [alias: "コンバージョンを日 × キャンペーンごとにまとめる"] {
    conv_date   <- raw_conversions.converted_at [pk, cast, note: "日時を日付に切り詰め、表示の日と突き合わせられるようにする"]
    campaign_id <- raw_conversions.campaign_id  [pk]
    conversions <- raw_conversions              [aggregate, note: "成果の件数"]
    revenue_yen <- raw_conversions.revenue_yen  [aggregate, note: "その日の売上の合計"]
    Note: "コンバージョン1件を、日 × キャンペーンに束ねる"
  }

  Process 3 [alias: "名前を付け、成果を寄せて仕上げる"] {
    Join imp, dwh_campaign [inner, note: "キャンペーンの名前・広告主・目的を付ける。両方にあるキャンペーンだけが残る"] {
      imp.campaign_id = dwh_campaign.campaign_id
    }
    Join imp, conv [left, note: "表示のある日 × キャンペーンを残し、コンバージョンを寄せる。表示の無い日のコンバージョンは落ちる"] {
      imp.served_date = conv.conv_date
      imp.campaign_id = conv.campaign_id
    }

    served_date     <- imp.served_date
    campaign_id     <- imp.campaign_id
    campaign_name   <- dwh_campaign.campaign_name
    advertiser_name <- dwh_campaign.advertiser_name
    objective_name  <- dwh_campaign.objective_name
    impressions     <- imp.impressions
    clicks          <- imp.clicks
    cost_yen        <- imp.cost_yen [function, note: "円未満を四捨五入する", expr: `round(imp.cost_yen, 0)`]
    conversions     <- conv.conversions [coalesce, note: "コンバージョンの無い日は0件として数える"]
    revenue_yen     <- conv.revenue_yen [coalesce, note: "コンバージョンの無い日は売上0円として数える"]
    ctr             <- imp.clicks, imp.impressions [case, note: "表示が0の日は NULL にして、0で割らない",
                         expr: `CASE WHEN imp.impressions = 0 THEN NULL ELSE round(imp.clicks / imp.impressions, 4) END`]
    cpa             <- imp.cost_yen, conv.conversions [case, note: "コンバージョンが0件の日は NULL にして、獲得単価を出さない"]
    Note: "キャンペーンの名前を付け、コンバージョンを寄せて、率と単価を出す"
  }
}
```

## 付録 B: DWH（工程が1つ。`Process 0` を省く）

```airdml
Lineage dwh_impression_fact [alias: "表示の事実を作る"] {
  Note: "表示1回ごとに、クリックの有無と円の費用を付ける。1行 = 1回の表示のまま変えない"

  Process 1 [alias: "クリックと費用を付ける"] {
    Join raw_impressions, raw_clicks [left, note: "クリックは表示1回に高々1件。クリックの無い表示も残す"] {
      raw_impressions.imp_id = raw_clicks.imp_id
    }

    imp_id      <- raw_impressions.imp_id [pk]
    served_date <- raw_impressions.served_at [cast, note: "日で集計できるよう、日付に切り詰める"]
    served_hour <- raw_impressions.served_at [function, note: "時間帯で見られるよう、時だけを取り出す", expr: `hour(raw_impressions.served_at)`]
    campaign_id <- raw_impressions.campaign_id
    media_id    <- raw_impressions.media_id
    device_type <- raw_impressions.device_type
    cost_yen    <- raw_impressions.cost_micros [calc, note: "百万分の1円の単位を、円に直す", expr: `raw_impressions.cost_micros / 1000000.0`]
    currency    <- "JPY" [constant, note: "費用はすべて円。通貨の違うデータと混ぜたときに区別できるよう、明示する"]
    clicked     <- raw_clicks.click_id [case, note: "クリックがあれば1、無ければ0"]
    Note: "表示に、クリックの有無と円の費用を付ける"
  }
}
```

テストでは、付録 A・B の `Lineage` に、作られる表（`mart_campaign_daily`・`dwh_impression_fact`）の `Table` を添えた文書を使う（`LINEAGE_TARGET_*` を出さないため）。

## 確認の記録

- 2026-11-28 型チェック（`tsc --noEmit`）は終了コード0。
- 2026-11-28 vitest は180件合格（既存の143件はそのまま、新しい `tests/lineage.test.ts` が37件）。`npm run build` 成功。
- 2026-11-28 `Lineage` を含まない誤りのある文書3つ（`lineage` という列の後ろに設定付きの `Table`・`Area` があるもの、`{` の無い `Lineage x [...]`）を、2.2.0（`main`）と、この変更の両方で解析し、表・領域・警告が同じになった。同じ結果をテストにした。
- 2026-11-28 `npm run test:esm` 成功。npm に入る実際のパッケージを Node ESM から import し、`lintLineages` と、`Lineage` の解析・書き出し・検査が動いた。
- 2026-11-28 `npm pack --dry-run` に入るファイルは47個。`main` の43個に `dist/lineage/lint.*` の4個が足されただけ。
- 2026-11-28 `SPECIFICATION.md` の 2.6 と README の `Lineage` の例を、ビルドした成果物で解析し、どれも警告なしで読めた。

## メモ・判断の記録

- 2026-11-28 文法は、たたき台（4版）で語と形を決めた: `Process 0` に矢印で順序を書く（mermaid に倣う）、番号は整数だけ、工程の参照は名前で、`Process 0` に作られる表を書く、結合の種類に `right`・`full` も持つ。
- たたき台からの直し: 付録の `expr:` の中の別名 `i.` を、工程・表の名前にそろえた（`expr:` は検査しないが、読み手が迷わないように）。工程2・3に `Note:` を足した（`LINEAGE_NOTE_MISSING` を付録で出さないため）。
- 2026-11-28 実装で決めた細部: `Process 0` の矢印の左に表の名前を書いた誤りも型で受けて検査で知らせるため、`LineageFlowEdge.from` を `number | string` にした。工程の中の行は次の記号で見分ける（`<-` が続けば列、`名前 ,` が続く `Join` は結合、`:` が続く `Note` は意図）。
- 2026-11-28 「決めたこと」の2で、`Lineage` の外の `=` などが、既存の構文の誤り（例: `default = 1` は「`:` が必要」）になるときは、既存の誤りのメッセージのまま、そのブロックだけを落とす。既存の読み取りが黙って読み飛ばす位置にあるときは、読み終えた後に記号を見つけて「Lineage ブロックの中でだけ使えます」と知らせて落とす。
- 2026-11-28 `Lineage` の始まりの見分け方を直した。`lineage varchar [not null]` のような列を `Lineage` の始まりと見て、`Lineage` を含まない文書でも誤りからの回復の結果が 2.2.0 と変わり、後ろの `Table` が落ちることがあった。`Lineage <名前> [ … ]` の形は、`]` の直後に `{` があるときだけ `Lineage` の始まりとする（列の後に `{` は来ない）。トップレベルの回復（`synchronize`）と、閉じていない `Table` の見つけ方の両方で、同じ見分け方を使う。
- 残っている回復の限界（このチケットでは直さない）: 最後の `}` が無い `Lineage` は、後ろの定義まで文書の終わりまで飛ばす。構文より緩く読むもの（cross でない `Join` のキーが0組、cross なのにキーがある、列が0行の工程、工程が0個の `Lineage`）は、警告も検査の知らせも出ない。必要になったら別のチケットにする。
- 既存の不具合（このチケットでは直さない）: 解析の警告の位置が `[4:3] [4:3] …` と二重に出る（`ParseError` のメッセージが位置を含み、警告をまとめる側がもう一度足している）。別のチケットにする。

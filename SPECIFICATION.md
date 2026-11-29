# AIR-DML仕様書
## AI-Ready Data Modeling Language Specification

**バージョン**: 2.4.0
**最終更新**: 2026-11-29
**対象**: AI、開発者、データアーキテクト
**提供**: データミネーションパートナーズ

---

## 1. 概要

AIR-DML（AI-Ready Data Modeling Language / エアー・ディーエムエル）は、**AI時代のデータモデリング言語**です。ゼロ依存の独自パーサーによりデータベーススキーマを定義し、ビジネスコンテキストとAI解釈可能な構造を統合します。

### 1.1 AIR-DMLとは

AIR-DMLは、データベーススキーマに**ビジネスコンテキスト**と**AI解釈可能な構造**を埋め込むことで、以下を実現します：

- **AIと人間の双方が理解しやすい**: 論理名、領域、説明文による文脈の明示化
- **視覚的な設計**: 座標・色・レイアウト情報の統合
- **ドメイン駆動設計のサポート**: Area（境界付きコンテキスト）による論理的分割
- **多言語対応**: aliasによる多言語論理名のサポート
- **AI推論の最適化**: 大規模言語モデルによる解釈・生成・変換を最大化

### 1.2 主要な拡張機能

| 機能 | 説明 | 用途 |
|------|------|------|
| **alias（論理名）** | テーブル・カラムの論理名（日本語など） | ビジネス用語の明示 |
| **Area（領域）** | テーブルのグルーピングと境界付きコンテキスト | ドメイン分割 |
| **CommonColumns** | Area内の共通カラム定義 | 設計パターンの共有 |
| **視覚情報** | 座標、色、サイズ | UIレンダリング |
| **database_type** | 領域ごとのDB種別 | ポリグロット永続化 |
| **Lineage（リネージ）** | 1つの表がどの表から、どんな加工を経て作られたか | 作られ方と加工の意図の明示 |

本仕様書は、AI言語モデルがAIR-DMLを正確に理解・生成できるように記述されています。

---

## 2. 基本構文

### 2.1 プロジェクト宣言

```airdml
// プロジェクト名
Project "プロジェクト名" {
  database_type: "PostgreSQL"
  Note: "プロジェクトの説明"
}
```

**パラメータ**:
- `database_type`: `PostgreSQL` | `MySQL` | `SQLite` | `SQL Server` | `Oracle` | `BigQuery` | `Redshift` | `Snowflake`
- `Note`: プロジェクトの説明（オプション）

---

### 2.2 テーブル定義

#### 基本形式

```airdml
Table table_name [alias: "テーブル論理名", pos_x: 100, pos_y: 200, color: "#1976D2"] {
  column_name data_type [constraints]

  Note: "テーブルの説明"
}
```

#### テーブル属性

| 属性 | 型 | 必須 | 説明 | 例 |
|------|-----|------|------|-----|
| `alias` | string | ❌ | テーブルの論理名（日本語など） | `"ユーザー"` |
| `pos_x` | number | ❌ | キャンバス上のX座標 | `100` |
| `pos_y` | number | ❌ | キャンバス上のY座標 | `200` |
| `color` | string | ❌ | テーブルヘッダーの色（HEX） | `"#1976D2"` |

#### 例

```airdml
Table users [alias: "ユーザー", pos_x: 100, pos_y: 100, color: "#1A365D"] {
  id serial [pk, alias: "ユーザーID"]
  username varchar(100) [not null, unique, alias: "ユーザー名"]
  email varchar(255) [not null, unique, alias: "メールアドレス"]
  created_at timestamp [not null, alias: "作成日時"]

  Note: "ユーザーアカウント情報を管理するテーブル"
}
```

---

### 2.3 カラム定義

#### 基本形式

```airdml
column_name data_type [constraint1, constraint2, ...]
```

#### カラム制約

| 制約 | 説明 | 例 |
|------|------|-----|
| `pk` | Primary Key（主キー） | `id serial [pk]` |
| `fk` | Foreign Key（外部キー、Refと併用） | `user_id integer [fk]` |
| `unique` | 一意制約 | `email varchar(255) [unique]` |
| `not null` | NULL不可 | `username varchar(100) [not null]` |
| `increment` | 自動採番 | `id integer [pk, increment]` |
| `hidden` | カラムを非表示扱いにする | `MANDT varchar(3) [hidden]` |
| `alias: "論理名"` | カラムの論理名（日本語など） | `[alias: "ユーザーID"]` |
| `note: "説明"` | カラムの説明・補足 | `[note: "メールアドレス（重複不可）"]` |
| `values: "k=v/..."` | 区分値（列挙型の選択肢）を定義 | `[values: "1=有効/2=無効/3=削除済"]` |
| `default: "値"` | デフォルト値 | `[default: "active"]` |

#### `values:` 区分値の書式

ステータス・種別・フラグなど、取りうる値が決まっているカラムに使用します。

```airdml
status varchar(1) [
  not null,
  alias: "ステータス",
  values: "1=有効/2=無効/3=削除済",
  default: "1"
]
```

- `key=ラベル` 形式で値と表示名を対応付ける
- 複数の値は `/` で区切る
- キーなし（ラベルのみ）も許容: `values: "有効/無効"`

#### データ型

データ型は、**プロジェクトの`database_type`**または**Areaの`database_type`**の指定に依存して、対象データベースに実在する型に自動切り替わります。

**PostgreSQL**:
- 整数: `integer`, `bigint`, `smallint`, `serial`, `bigserial`
- 文字列: `varchar`, `text`, `char`
- 真偽値: `boolean`
- 日付: `date`, `timestamp`, `timestamptz`, `time`
- JSON: `json`, `jsonb`
- その他: `uuid`, `decimal`, `numeric`, `real`, `double precision`, `bytea`

**MySQL**:
- 整数: `int`, `bigint`, `smallint`, `tinyint`, `mediumint`
- 文字列: `varchar`, `text`, `char`
- 真偽値: `boolean`
- 日付: `date`, `datetime`, `timestamp`, `time`
- JSON: `json`
- その他: `decimal`, `numeric`, `float`, `double`, `blob`

**Oracle**:
- 整数: `number`
- 文字列: `varchar2`, `char`, `nvarchar2`, `nchar`, `clob`, `nclob`
- 日付: `date`, `timestamp`
- その他: `blob`, `raw`

**SQL Server**:
- 整数: `int`, `bigint`, `smallint`, `tinyint`
- 文字列: `varchar`, `nvarchar`, `text`, `ntext`, `char`, `nchar`
- 真偽値: `bit`
- 日付: `date`, `datetime`, `datetime2`, `smalldatetime`, `time`
- その他: `decimal`, `numeric`, `float`, `real`, `binary`, `varbinary`

**SQLite**:
- 整数: `integer`
- 文字列: `text`
- 真偽値: `integer`（0/1）
- 日付: `text`, `integer`, `real`
- その他: `blob`, `real`

**BigQuery**:
- 整数: `int64`
- 文字列: `string`
- 真偽値: `bool`
- 日付: `date`, `datetime`, `timestamp`, `time`
- JSON: `json`
- その他: `numeric`, `bignumeric`, `float64`, `bytes`, `array`, `struct`

#### 例

```airdml
Table posts {
  id serial [pk, alias: "投稿ID"]
  user_id integer [fk, not null, alias: "ユーザーID"]
  title varchar(255) [not null, alias: "タイトル"]
  content text [not null, alias: "本文"]
  published boolean [not null, alias: "公開フラグ"]
  created_at timestamp [not null, alias: "作成日時"]
  updated_at timestamp [not null, alias: "更新日時"]
}
```

---

### 2.4 リレーション（参照）

#### 基本形式

```airdml
Ref: from_table.from_column relationship_type to_table.to_column [attributes]
```

#### リレーションシップ種別

| 記号 | 意味 | 型名 |
|------|------|------|
| `-` | 1対1（One-to-One） | `one-to-one` |
| `>` | 多対1（Many-to-One） | `many-to-one` |
| `<` | 1対多（One-to-Many） | `one-to-many` |
| `<>` または `><` | 多対多（Many-to-Many） | `many-to-many` |
| `~` | 不確定（AI推論用） | `any` |

#### リレーション属性

| 属性 | 型 | 説明 | 例 |
|------|-----|------|-----|
| `swap_edge` | boolean | エッジの描画方向を反転 | `[swap_edge: true]` |

#### 例

```airdml
Ref: profiles.user_id - users.id
Ref: posts.user_id > users.id
Ref: comments.post_id > posts.id
Ref: comments.user_id > users.id
```

---

### 2.5 Area（領域）定義

テーブルをグルーピングし、論理的な領域（境界付きコンテキスト）を定義します。

#### 基本形式

```airdml
Area "領域名" [attributes] {
  table1
  table2
  ...

  CommonColumns: [
    column_name data_type [constraints]
    ...
  ]
}
```

#### Area属性

| 属性 | 型 | 必須 | 説明 | 例 |
|------|-----|------|------|-----|
| `pos_x` | number | ❌ | 領域のX座標 | `50` |
| `pos_y` | number | ❌ | 領域のY座標 | `50` |
| `width` | number | ❌ | 領域の幅 | `600` |
| `height` | number | ❌ | 領域の高さ | `300` |
| `color` | string | ❌ | 領域の色（HEX） | `"#1976D2"` |
| `database_type` | string | ❌ | 領域のDB種別 | `"PostgreSQL"` |
| `note` | string | ❌ | 領域の説明 | `"ユーザー管理領域"` |

#### CommonColumns（共通カラム）

Area内のすべてのテーブルに共通するカラム（created_at, updated_atなど）を定義します。
実際のテーブル定義には含まれず、論理的な共通仕様として記述されます。

#### 例

```airdml
Area "ユーザー管理" [
  pos_x: 50,
  pos_y: 50,
  width: 600,
  height: 300,
  color: "#1976D2",
  database_type: "PostgreSQL",
  note: "ユーザーアカウントとプロフィール情報を管理する領域"
] {
  users
  profiles

  CommonColumns: [
    created_at timestamp [not null, alias: "作成日時"]
    updated_at timestamp [not null, alias: "更新日時"]
  ]
}

Area "コンテンツ管理" [
  pos_x: 50,
  pos_y: 400,
  width: 600,
  height: 350,
  color: "#9333EA",
  database_type: "PostgreSQL",
  note: "投稿やコメントなどのコンテンツを管理する領域"
] {
  posts
  comments

  CommonColumns: [
    created_at timestamp [not null, alias: "作成日時"]
    updated_at timestamp [not null, alias: "更新日時"]
  ]
}
```

### 2.6 Lineage（リネージ）

`Lineage` は、**1つの表がどの表から、どんな加工を経て作られたか**を書くブロックです（2.3.0〜）。AIR-DML は手続き（SQL）の写しではなく、加工の意味と設計の意図を残す言語なので、`Lineage` でも主役は意図の一文（`Note:`・`note:`）です。式（`expr:`）は任意の補足です。

#### 基本形式

```airdml
Lineage 作られる表 [alias: "説明"] {
  Note: "ブロック全体の意図"

  Process 0 {                                   // 加工の順序（工程が1つなら省ける）
    1 -> 3
    2 -> 3
    3 -> 作られる表
  }

  Process 番号 名前 [alias: "工程の説明"] {
    Join A, B [結合の種類, note: "結合の意図"] {
      A.列 = B.列
    }
    作られる列 <- 元, 元 [属性, …]
    Note: "工程の意図"
  }
}
```

| 要素 | 決まり |
|---|---|
| `Lineage 作られる表` | トップレベルに置く。名前の書き方は `Table` の名前と同じ。同じ名前の `Lineage` は1つだけ |
| `Process 0 { … }` | 加工の順序。`番号 -> 番号` を並べる（`1 -> 2 -> 4` と続けてもよい）。最後の工程から作られる表へ矢印を1本書く。元の表は書かない。工程が1つだけなら省いてよく、`1 -> 作られる表` とみなす |
| `Process 番号 名前` | 番号は1以上の整数。名前は任意で、ほかの工程から結果の列を `名前.列` で参照するときに付ける |
| `Join A, B [種類]` | `A`・`B` は表の名前か工程の名前。種類は `inner`・`left`・`right`・`full`・`cross`。キーは `A.列 = B.列` を1行に1組。`cross` は `{ }` ごと省ける |
| `作られる列 <- 元, …` | 元は3通り: `名前.列`（表か工程の列）／`名前`（表全体。行を数えるとき）／`"…"`（固定値）。`.` を含む名前は `"…"` で囲み、`"raw.events".user_id` のように書く |
| 列の属性 | `pk`（工程の1行を決める列）、加工の種類（下の表から1つまで。書かなければそのまま写す）、`note: "…"`、`` expr: `…` ``（任意の式。検査しない） |
| `Note:` | ブロック全体と工程に書ける。三連クォート（`'''`）の複数行も使える |
| 未知の属性 | 読み飛ばす |

| 加工の種類 | 意味 |
|---|---|
| `aggregate` | 集計（数える・足すなど） |
| `cast` | 型を変える・切り詰める |
| `calc` | 計算 |
| `function` | 関数を通す |
| `case` | 条件で値を決める |
| `coalesce` | NULL を別の値に置き換える |
| `constant` | 固定値 |

- 予約語は増やしていません。`Lineage`・`Process`・`Join` と、結合・加工の種類の語は、その位置でだけ語として読むので、表や列の名前にも使えます。
- 記号 `<-`・`->`・`=` は `Lineage` の中でだけ使えます。外に書くと、そのブロックだけが落ち、警告が出ます。
- 列の型や論理名は `Table` に書き、`Lineage` には書きません。最後の工程の列は、作られる表（`Table`）の列と一致させます。
- `Lineage` の中の `//` コメントは、書き出しでは残りません。
- 2.3.0 より古いパーサーは、`Lineage` を含む文書を読めません（`=` で文書全体の解析が失敗します）。

#### `Process 0` の読み方

`Process 0` は工程ではなく、**工程どうしのつながりだけを書く目次**です。番号 `0` は目次のために取ってあり、工程には 1 から番号を付けます。

| 書き方 | 読み方 |
|---|---|
| `1 -> 3` | 工程1の結果を、工程3が使う |
| `1 -> 2 -> 4` | `1 -> 2` と `2 -> 4` をまとめて書いたもの |
| `3 -> 作られる表` | 工程3が最後の工程で、その結果が作られる表になる（この矢印はちょうど1本） |

下の例の MART は、次のように読みます。

```airdml
Process 0 {
  1 -> 3                     // 工程1（imp）の結果を、工程3が使う
  2 -> 3                     // 工程2（conv）の結果も、工程3が使う
  3 -> mart_campaign_daily   // 工程3の結果が、作られる表になる
}
```

- 工程の番号は、工程を指す名札です。どの順に作るかは、番号の大小ではなく矢印で決まります。
- 工程の名前（`Process 1 imp` の `imp`）は、ほかの工程から結果の列を `imp.列` で使うための名前で、番号とは別に付けます。
- SQL で読むと、名前の付いた途中の工程は WITH 句に、最後の工程は作られる表を作る SELECT にあたります（読み方の説明としてだけ示します）。
- 工程が1つだけなら `Process 0` を省けます（`1 -> 作られる表` とみなします）。
- 工程の中でほかの工程の結果（`imp.列`）を使っているのに、`Process 0` の矢印でその工程からたどれないと、`lintLineages` が `LINEAGE_FLOW_MISSING`（warning）で知らせます。逆に、結果を使っていない工程からの矢印は知らせません。

#### 結合の順

1つの工程に `Join` を複数書いたときは、次のように読みます。

1. `Join` は、**書いた順**に結合します。
2. 最初の `Join A, B` の `A` が**起点**（SQL の `FROM` の表）になり、そこへ `B` を結合します。
3. 2つ目以降の `Join A, B` は、**それまでの結果**に `B` を結合します。`A` には、それまでに出てきた名前（起点か、前の `Join` の `B`）を書きます。`B` には、その工程でまだ出てきていない名前を書きます。
4. 結合の種類は「それまでの結果 `<種類>` JOIN `B`」と読みます。

| 種類 | 残る行 |
|---|---|
| `left` | それまでの結果をすべて残し、`B` の行を寄せる（相手が無ければ `B` の列は NULL） |
| `right` | `B` の行をすべて残す |
| `inner` | 両方に相手がある行だけ |
| `full` | 両方の行をすべて残す |
| `cross` | すべての組み合わせ（キーを書かない） |

5. この順は、`lintLineages` では確かめません。

下の例の MART の `Process 3` は、SQL で読むと次の順になります（AIR-DML は SQL の写しではないので、読み方の説明としてだけ示します）。

```sql
FROM imp                                            -- 最初の Join の左が起点
INNER JOIN dwh_campaign
  ON imp.campaign_id = dwh_campaign.campaign_id     -- 1つ目の Join
LEFT JOIN conv
  ON imp.served_date = conv.conv_date
 AND imp.campaign_id = conv.campaign_id             -- 2つ目の Join。それまでの結果を残し、conv を寄せる
```

#### 検査（`lintLineages`）

解析とは別の関数 `lintLineages(diagram)` が、構造の誤り（error）と意図の書き漏れ（warning）を返します。

| code | 重さ | 何を知らせるか |
|---|---|---|
| `LINEAGE_FLOW_CYCLE` | error | `Process 0` の矢印が輪になっている |
| `LINEAGE_FLOW_TARGET` | error | 作られる表への矢印が1本でない |
| `LINEAGE_FLOW_UNKNOWN` | error | 矢印の先や元が、ブロックの無い番号か、作られる表以外の表の名前（作られる表を矢印の左に書いたときも） |
| `LINEAGE_PROCESS_NOT_IN_FLOW` | error | ある工程が `Process 0` に出てこない |
| `LINEAGE_FLOW_OMITTED` | error | 工程が2つ以上あるのに `Process 0` が無い |
| `LINEAGE_DUPLICATE` | error | 同じ名前の `Lineage`、同じ番号の `Process`、同じ名前の工程がある |
| `LINEAGE_NAME_CONFLICT` | error | 工程の名前が表の名前と同じ |
| `LINEAGE_FLOW_MISSING` | warning | ある工程がほかの工程の結果を使っているのに、`Process 0` でその工程から辿れない |
| `LINEAGE_JOIN_KIND_MISSING` | warning | 結合の種類が書かれていない |
| `LINEAGE_NOTE_MISSING` | warning | 工程・結合・加工の種類がある列に意図（`Note:`／`note:`）が無い |
| `LINEAGE_TARGET_TABLE_MISSING` | warning | 作られる表と同じ名前の `Table` が無い |
| `LINEAGE_TARGET_COLUMNS` | warning | 最後の工程の列と、作られる表の列が一致しない |

#### 例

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

工程が複数ある例（MART）:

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

### 2.7 複数のファイル

大きなモデル（表が数十〜数百、`Lineage` も多いもの）は、複数の .aml ファイルに分けて書けます（2.4.0〜）。**ファイル名の接頭辞が同じファイルが、1つのモデル**になります。構文は足していません。どのファイルも、これまでの構文のまま、1つのファイルとしても読めます。

複数のファイルは、`parseAirDMLFiles(files, options?)` で読みます。`files` は `{ name, text }` の並びで、並びの順をファイルの順とします（`name` はファイルの名前で、誤りや警告にも出します。パスでもかまいません）。返す形は `parseAirDMLSafe` と同じ `ParseResult` です。

#### ファイル名の付け方

**接頭辞**は、ファイル名（`name` のうち、最後の `/` か `\` より後ろ）の、最初の `.` より前の部分です。1つのモデルのファイルには、同じ接頭辞を付けます。

| ファイル名 | 接頭辞 |
|---|---|
| `sales.aml` | `sales` |
| `sales.customers.aml` | `sales` |
| `sales.lineage.mart.aml` | `sales` |
| `models/v1.0/sales.orders.aml` | `sales`（フォルダーの名前の `.` は数えません） |
| `pipeline.aml` | `pipeline` |

接頭辞は、大文字と小文字を区別して、そのまま比べます（`Sales.aml` と `sales.aml` は別の接頭辞です）。

#### 分け方

- 層（Area）の数と名前は、利用者の設計で決まります。RAW・DWH・MART の3層とは限りません。
- ファイルは、層ごとに分けなくてかまいません。たとえば次のように分けられます。
  - **業務ドメインごと**: 顧客・受注・商品など（`sales.customers.aml`・`sales.orders.aml`）
  - **データの種類ごと**: 取り込んだままのデータ・整えたデータ・集計した表など（`sales.raw.aml`・`sales.mart.aml`）
  - **`Lineage` を別のファイルに**: `Lineage` は大きくなりやすいので、表とは別のファイルに置けます。`Lineage` だけのファイルも置けます（`sales.lineage.aml`）
- 同じ名前の Area を、複数のファイルに書けます（1つの Area に合わさります）。
- どのファイルを渡すかは、読むツールが決めます（たとえば、フォルダーの中の .aml を名前の順に、など）。この仕様が決めるのは、渡されたファイルの選び方と合わせ方だけです。

#### どのファイルを合わせるか

- 合わせるファイルは、ファイル名の接頭辞で選びます。中身を読む前に選べます。
- `options.project` を指定したときは、接頭辞がそれと同じファイルだけを読んで合わせます。接頭辞の違うファイルは**読みません**（字句の誤りがあっても、誤りにしません）。合わせなかったことは、警告にします。
- `options.project` を省いたときは、すべてのファイルの接頭辞が同じでなければ誤りです（見つかった接頭辞とファイルの名前を並べます）。
- `Project` は、どれか1つのファイルに書けば足ります。`Project` を書いていないファイルも合わせます（`Lineage` だけのファイルに `Project` を書かなくてかまいません）。
- 合わせた `Diagram` の `project`（と `name`）は、最初に `Project` を書いたファイルの名前です。どのファイルにも無ければ、接頭辞です。
- 読んだファイルの `Project` の名前が接頭辞と違えば、警告にします（合わせるのはやめません）。

#### 合わせ方

| 要素 | 合わせ方 |
|---|---|
| 表 | ファイルの順・ファイルの中の順に並べます。同じ名前の表が2つ以上のファイルにあれば誤りです |
| Area | 同じ名前の Area は1つに合わせ、表の並びをファイルの順に足します（すでにある表は足しません）。`CommonColumns` も足します（同じ名前の列は、先のものを使います）。属性（`pos_x`・`pos_y`・`width`・`height`・`color`・`database_type`・`labelHorizontal`・`labelVertical`・`Note`）は、先に書いたファイルのものを使い、食い違えば警告にします。1つのファイルの中にある同じ名前の Area どうしは、これまでどおり合わせません（先のファイルに同じ名前の Area があれば、どちらもそれに合わさります） |
| Ref | すべてのファイルの表を合わせてから解決します。別のファイルの表を指せます |
| Lineage | すべてのファイルの表を合わせてから扱います。作られる表・元の表が、別のファイルにあってかまいません。同じ表を作る `Lineage` が2つ以上あれば、1つのファイルのときと同じく、`lintLineages` が `LINEAGE_DUPLICATE` を出します |
| Project | `database_type`・`Note` は、先に書いたファイルのものを使い、食い違えば警告にします |

合わせた結果は、1つのファイルに書いたときと同じ形の `Diagram` です。`lintLineages` もそのまま使えます。ファイルが1つで、`Project` の名前が接頭辞と同じときの `Diagram` は、`parseAirDMLSafe` と同じです（警告と、読めないときの誤りには、ファイルの名前が付きます）。`exportToAirDML` は、合わせた `Diagram` を1つのテキストとして書き出します（元のファイルごとには戻しません）。

#### 誤りと警告

誤りのときは `success: false` で、`diagram` を返しません。警告と、読めないファイルの誤りは、どのファイルのものかが分かるよう、ファイルの名前で始まります（ファイルが1つのときも付きます）。同じ名前の表の誤りと、接頭辞の誤りは、本文にファイルの名前を含みます。

| 種類 | 何を知らせるか |
|---|---|
| 誤り | 選んだファイルに、字句・構文の誤りで読めないものがある（`<ファイル名>: 字句解析エラー: [行:列] …`）。選ばなかったファイルは読まないので、誤りになりません |
| 誤り | `options.project` を省いたのに、接頭辞が2つ以上ある。`options.project` の接頭辞のファイルが無い。ファイルが1つも無い |
| 誤り | 同じ名前の表が2つのファイルにある（表の名前と、両方のファイルの名前を出します） |
| 警告 | 接頭辞の違うファイルを読まずに合わせなかった |
| 警告 | 読んだファイルの `Project` の名前が、接頭辞と違う |
| 警告 | 同じ名前の Area・`Project` の属性が食い違い、先のファイルのものを使った |
| 警告 | ファイルの中の解析の警告（`<ファイル名>: [行:列] …`。位置は1回だけ出します） |

#### 例

顧客と受注を業務ドメインごとに分け、集計した表と、その `Lineage` をそれぞれ別のファイルに置く例です。4つのファイルの接頭辞は、どれも `sales` です。`Project` は `sales.customers.aml` にだけ書いています。`sales.orders.aml` の `Ref` と `sales.lineage.aml` の `Lineage` は、別のファイルの表を指しています。Area「基幹」は、2つのファイルに書かれ、1つに合わさります（表の並びは `customers`・`orders`）。

**`sales.customers.aml`**（顧客。`Project` はこのファイルにだけ書く）

```airdml
Project "sales" {
  database_type: "PostgreSQL"
}

Table customers [alias: "顧客"] {
  id integer [pk, alias: "顧客ID"]
  name varchar(100) [not null, alias: "顧客名"]
}

Area "基幹" [color: "#1976D2"] {
  customers

  CommonColumns: [
    created_at timestamp [not null, alias: "作成日時"]
  ]
}
```

**`sales.orders.aml`**（受注）

```airdml
Table orders [alias: "受注"] {
  id integer [pk, alias: "受注ID"]
  customer_id integer [not null, alias: "顧客ID"]
  ordered_at timestamp [not null, alias: "受注日時"]
  amount_yen bigint [not null, alias: "受注金額（円）"]
}

Ref: orders.customer_id > customers.id

Area "基幹" {
  orders
}
```

**`sales.mart.aml`**（集計した表）

```airdml
Table mart_customer_monthly [alias: "顧客の月次売上"] {
  customer_id integer [pk, alias: "顧客ID"]
  order_month date [pk, alias: "受注月"]
  customer_name varchar(100) [alias: "顧客名"]
  sales_yen bigint [alias: "売上（円）"]
}

Area "集計" [color: "#9333EA"] {
  mart_customer_monthly
}
```

**`sales.lineage.aml`**（`Lineage` だけ）

```airdml
Lineage mart_customer_monthly [alias: "顧客の月次売上を作る"] {
  Note: "1行 = 顧客 × 月。受注を月ごとに束ね、顧客の名前を付ける"

  Process 1 {
    Join orders, customers [inner, note: "顧客の名前を付ける。受注には必ず顧客がある"] {
      orders.customer_id = customers.id
    }

    customer_id   <- orders.customer_id [pk]
    order_month   <- orders.ordered_at [pk, function, note: "日時を、その月の1日に切り詰める"]
    customer_name <- customers.name
    sales_yen     <- orders.amount_yen [aggregate, note: "その月の受注金額の合計"]
    Note: "受注を顧客 × 月に束ね、顧客の名前を付ける"
  }
}
```

```typescript
import { parseAirDMLFiles, lintLineages } from 'air-dml';

const result = parseAirDMLFiles([
  { name: 'sales.customers.aml', text: customersText },
  { name: 'sales.orders.aml', text: ordersText },
  { name: 'sales.mart.aml', text: martText },
  { name: 'sales.lineage.aml', text: lineageText },
]);
if (result.success && result.diagram) {
  console.log(result.diagram.project); // 'sales'
  console.log(result.diagram.tables.map((t) => t.name));
  // ['customers', 'orders', 'mart_customer_monthly']
  console.log(lintLineages(result.diagram));
  // []
}
```

---

## 3. 完全な例

```airdml
// サンプルER図
Project "Sample Project" {
  database_type: "PostgreSQL"
}

Table users [alias: "ユーザー", pos_x: 100, pos_y: 100, color: "#1A365D"] {
  id serial [pk, alias: "ユーザーID"]
  username varchar(100) [not null, unique, alias: "ユーザー名"]
  email varchar(255) [not null, unique, alias: "メールアドレス"]
  created_at timestamp [not null, alias: "作成日時"]

  Note: "ユーザーアカウント情報"
}

Table profiles [alias: "プロフィール", pos_x: 500, pos_y: 100, color: "#1A365D"] {
  id serial [pk, alias: "プロフィールID"]
  user_id integer [fk, not null, unique, alias: "ユーザーID"]
  full_name varchar(200) [alias: "氏名"]
  bio text [alias: "自己紹介"]
  avatar_url varchar(500) [alias: "アバターURL"]
}

Table posts [alias: "投稿", pos_x: 100, pos_y: 450, color: "#9333EA"] {
  id serial [pk, alias: "投稿ID"]
  user_id integer [fk, not null, alias: "ユーザーID"]
  title varchar(255) [not null, alias: "タイトル"]
  content text [not null, alias: "内容"]
  status varchar(1) [not null, alias: "公開ステータス", values: "1=公開/2=下書き/3=非公開", default: "2"]
  created_at timestamp [not null, alias: "作成日時"]
  updated_at timestamp [not null, alias: "更新日時"]
}

Table comments [alias: "コメント", pos_x: 500, pos_y: 450, color: "#9333EA"] {
  id serial [pk, alias: "コメントID"]
  post_id integer [fk, not null, alias: "投稿ID"]
  user_id integer [fk, not null, alias: "ユーザーID"]
  content text [not null, alias: "コメント内容"]
  created_at timestamp [not null, alias: "作成日時"]
}

Ref: profiles.user_id - users.id
Ref: posts.user_id > users.id
Ref: comments.post_id > posts.id
Ref: comments.user_id > users.id

Area "ユーザー管理" [
  pos_x: 50,
  pos_y: 50,
  width: 600,
  height: 300,
  color: "#1976D2",
  database_type: "PostgreSQL",
  note: "ユーザーアカウントとプロフィール情報を管理する領域"
] {
  users
  profiles

  CommonColumns: [
    created_at timestamp [not null, alias: "作成日時"]
    updated_at timestamp [not null, alias: "更新日時"]
  ]
}

Area "コンテンツ管理" [
  pos_x: 50,
  pos_y: 400,
  width: 600,
  height: 350,
  color: "#9333EA",
  database_type: "PostgreSQL",
  note: "投稿やコメントなどのコンテンツを管理する領域"
] {
  posts
  comments

  CommonColumns: [
    created_at timestamp [not null, alias: "作成日時"]
    updated_at timestamp [not null, alias: "更新日時"]
  ]
}
```

---

## 4. AIR-DML拡張機能まとめ

### 4.1 拡張属性一覧

#### テーブルレベル
- `alias`: テーブルの論理名（日本語など）
- `pos_x`, `pos_y`: キャンバス上の座標
- `color`: テーブルヘッダーの色

#### カラムレベル
- `alias`: カラムの論理名（日本語など）
- `note`: カラムの説明・補足
- `values`: 区分値の定義（`"key=ラベル/..."` 形式）
- `default`: デフォルト値
- `hidden`: キャンバス非表示フラグ

#### リレーションレベル
- `swap_edge`: エッジの描画方向を反転

#### Areaレベル（完全独自）
- `pos_x`, `pos_y`: 領域の座標
- `width`, `height`: 領域のサイズ
- `color`: 領域の枠線色
- `database_type`: 領域のDB種別
- `note`: 領域の説明
- `CommonColumns`: 領域内共通カラム定義

#### Lineageレベル（完全独自。2.6）
- `alias`: Lineage・工程の説明
- `Note`: Lineage・工程の意図
- 結合: `inner`・`left`・`right`・`full`・`cross`、`note`
- 列: `pk`、加工の種類（`aggregate`・`cast`・`calc`・`function`・`case`・`coalesce`・`constant`）、`note`、`expr`

---

## 5. AI生成時のガイドライン

AIがAIR-DMLを生成する際は、以下のルールに従ってください。

### 5.1 クイックリファレンス（AIプロンプト用）

以下はAIがAIR-DMLを生成する際の最小限の構文リファレンスです：

```airdml
// ========================================
// テーブル定義
// ========================================
Table テーブル名 [alias: "日本語名"] {
  カラム名 データ型 [制約, alias: "日本語名"]
}

// ========================================
// 制約一覧
// ========================================
[pk]                           // 主キー
[fk]                           // 外部キー（Refと併用）
[unique]                       // 一意制約
[not null]                     // NOT NULL
[increment]                    // 自動採番（serialと併用不要）
[hidden]                       // キャンバス非表示
[alias: "日本語名"]            // 論理名
[note: "説明"]                 // カラム説明
[values: "1=有効/2=無効"]      // 区分値（選択肢の列挙）
[default: "値"]                // デフォルト値

// ========================================
// データ型（PostgreSQL）
// ========================================
serial                  // 自動採番整数（PKに使用）
integer, bigint         // 整数
varchar(n), text        // 文字列
boolean                 // 真偽値
date, timestamp         // 日時
json, jsonb             // JSON
uuid                    // UUID

// ========================================
// リレーション定義
// ========================================
Ref: テーブルA.カラム > テーブルB.カラム   // 多対1（A→B）
Ref: テーブルA.カラム < テーブルB.カラム   // 1対多（A←B）
Ref: テーブルA.カラム - テーブルB.カラム   // 1対1

// 例: posts.user_id > users.id
//     ↑ 多くのpostsが1つのuserを参照

// ========================================
// Area定義（オプション）
// ========================================
Area "エリア名" [color: "#1976D2"] {
  テーブル1
  テーブル2
}

// ========================================
// Lineage定義（オプション。表の作られ方）
// ========================================
Lineage 作られる表 [alias: "説明"] {
  Process 0 {
    1 -> 2 -> 作られる表         // 加工の順序（工程が1つなら省く）
  }
  Process 1 a [alias: "工程の説明"] {
    Join 表A, 表B [left, note: "結合の意図"] {
      表A.キー = 表B.キー
    }
    列 <- 表A.列 [pk]
    件数 <- 表A [aggregate, note: "行を数える"]
    Note: "工程の意図"
  }
  Process 2 [alias: "仕上げ"] {
    列 <- a.列
    件数 <- a.件数
    Note: "工程の意図"
  }
}
```

### 5.2 完全な出力例

```airdml
// 定期購入機能
Table subscriptions [alias: "定期購入"] {
  id serial [pk, alias: "定期購入ID"]
  user_id integer [fk, not null, alias: "ユーザーID"]
  product_id integer [fk, not null, alias: "商品ID"]
  delivery_frequency text [not null, alias: "配送頻度"]
  status varchar(10) [not null, alias: "ステータス", values: "active=有効/paused=停止/cancelled=解約", default: "active"]
  next_delivery_date date [not null, alias: "次回配送予定日"]
  start_date date [not null, alias: "開始日"]
  end_date date [alias: "終了日"]
  created_at timestamp [not null, alias: "作成日時"]
  updated_at timestamp [not null, alias: "更新日時"]
}

Table subscription_deliveries [alias: "定期購入配送履歴"] {
  id serial [pk, alias: "配送履歴ID"]
  subscription_id integer [fk, not null, alias: "定期購入ID"]
  scheduled_date date [not null, alias: "配送予定日"]
  actual_date date [alias: "実際の配送日"]
  status varchar(10) [not null, alias: "配送ステータス", values: "pending=未発送/shipped=発送済/delivered=配達完了", default: "pending"]
  created_at timestamp [not null, alias: "作成日時"]
  updated_at timestamp [not null, alias: "更新日時"]
}

Ref: subscriptions.user_id > users.id
Ref: subscriptions.product_id > products.id
Ref: subscription_deliveries.subscription_id > subscriptions.id
```

### 5.3 重要な注意事項

**必ず守ること：**
- alias の値は**ダブルクォート**で囲む: `alias: "論理名"` ✅
- シングルクォートは使用しない: `alias: '論理名'` ❌
- 外部キーカラムには `[fk]` を付ける
- リレーションは `Ref:` で別途定義する
- カラム定義行にインラインコメント（`//`）を入れない

**座標・色（オプション）：**
- テーブル: `[alias: "名前", pos_x: 100, pos_y: 200, color: "#1976D2"]`
- Area: `[pos_x: 50, pos_y: 50, width: 600, height: 300, color: "#1976D2"]`

### 5.4 必須要素
1. 各テーブルに`alias`（論理名）を設定
2. 主キーには`[pk]`、外部キーには`[fk]`を明示
3. リレーションは`Ref`構文で明示的に定義

### 5.5 推奨要素
1. カラムに`alias`（論理名）を設定
2. テーブルに`pos_x`, `pos_y`を設定（自動レイアウトされない場合）
3. 論理的なグループがある場合は`Area`を定義
4. 共通カラム（created_at, updated_atなど）は`CommonColumns`で定義

---

---

## 7. バージョン履歴

| バージョン | 日付 | 変更内容 |
|------------|------|----------|
| 2.4.0 | 2026-11-29 | 複数のファイルを `Project` の名前で1つのモデルにまとめて読む（2.7・`parseAirDMLFiles`） |
| 2.3.0 | 2026-11-28 | `Lineage` ブロック（表の作られ方）と検査 `lintLineages` を追加 |
| 2.1.10 | 2026-05-10 | ドキュメント整備・仕様書を現バージョンに同期 |
| 2.1.9 | 2026-04-25 | `values:` / `default:` カラム属性追加、SAP R/3名前空間対応 |
| 2.1.8 | 2026-04-02 | `hidden` カラム属性追加 |
| 2.1.7 | 2026-04-02 | 属性キーワードをカラム名として使用可能に |
| 2.1.6 | 2026-03-30 | 予約語をカラム名として使用可能に |
| 2.1.5 | 2026-03-30 | スペースを含む型名のエクスポート修正 |
| 2.1.4 | 2026-03-29 | PostgreSQL SQL標準型名を追加 |
| 2.1.3 | 2026-03-28 | 全8DBの型リスト拡充 |
| 2.1.2 | 2026-03-27 | Snowflakeデータベース型サポート追加 |
| 2.1.1 | 2026-01-28 | exportToAirDML出力の冗長コメント削除 |
| 2.1 | 2025-01-11 | `default`カラム制約を構文から削除（v2.1.9で再設計・復活） |
| 2.0 | 2025-01-10 | ゼロ依存の独自パーサーを実装 |
| 1.0 | 2025-01-02 | AIR-DML規格として正式リリース |

---

## 8. 商標・ライセンス

### 8.1 商標について

**AIR-DML™** (AI-Ready Data Modeling Language) は、株式会社データミネーションパートナーズの商標です（商標出願中：商願2026-000274）。

*AIR-DML™ — The Open Standard for AI-Ready Data Modeling.*

本規格は、**AI（大規模言語モデル）によるデータの解釈・生成・変換を最大化する**ために設計された、次世代のデータモデリング言語です。

### 8.2 仕様の利用ライセンス

本仕様書は **MITライセンス** の下で公開されています。

- **自由な実装**: AIR-DMLに準拠したパーサー、エディタ、AIプロンプトの商用利用・公開は自由です。
- **AIモデルへの学習**: 各AIベンダーによる、モデルの微調整（Fine-tuning）やインコンテキスト学習への本仕様の利用を全面的に許可します。
- **帰属表示**: 本仕様を利用する場合、「AIR-DML™ by データミネーションパートナーズ」の表記を推奨します（任意）。

### 8.3 エコシステムの保護

「AIR-DML」の名称を冠するツールや拡張機能を作成する場合は、ユーザーの混乱を避けるため、本仕様との互換性を維持することを推奨します。

### 8.4 Mode-ai実装について

- **Mode-ai**: AIR-DML規格の公式参照実装
- **ライセンス**: Proprietary（データミネーションパートナーズ）
- **役割**: AIR-DMLの実証・普及を目的とした先進的なビジュアルERDツール

---

**策定**: データミネーションパートナーズ
**技術協力**: Claude Opus 4.5 (Anthropic)
**公開日**: 2025-01-02
**ライセンス**: MIT License (本仕様書)

/**
 * Lineage block (T-002)
 *
 * The examples A and B are the same as the appendices of
 * specs/data/T-002_SPEC.md.
 */

import { describe, it, expect } from 'vitest';
import {
  parseAirDMLSafe,
  exportToAirDML,
  lintLineages,
} from '../src/index';
import type { Diagram, Lineage, LineageIssueCode } from '../src/index';
import { KEYWORDS } from '../src/parser/new/tokens';

const EXAMPLE_A = `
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
    cost_yen        <- imp.cost_yen [function, note: "円未満を四捨五入する", expr: \`round(imp.cost_yen, 0)\`]
    conversions     <- conv.conversions [coalesce, note: "コンバージョンの無い日は0件として数える"]
    revenue_yen     <- conv.revenue_yen [coalesce, note: "コンバージョンの無い日は売上0円として数える"]
    ctr             <- imp.clicks, imp.impressions [case, note: "表示が0の日は NULL にして、0で割らない",
                         expr: \`CASE WHEN imp.impressions = 0 THEN NULL ELSE round(imp.clicks / imp.impressions, 4) END\`]
    cpa             <- imp.cost_yen, conv.conversions [case, note: "コンバージョンが0件の日は NULL にして、獲得単価を出さない"]
    Note: "キャンペーンの名前を付け、コンバージョンを寄せて、率と単価を出す"
  }
}
`;

const EXAMPLE_B = `
Lineage dwh_impression_fact [alias: "表示の事実を作る"] {
  Note: "表示1回ごとに、クリックの有無と円の費用を付ける。1行 = 1回の表示のまま変えない"

  Process 1 [alias: "クリックと費用を付ける"] {
    Join raw_impressions, raw_clicks [left, note: "クリックは表示1回に高々1件。クリックの無い表示も残す"] {
      raw_impressions.imp_id = raw_clicks.imp_id
    }

    imp_id      <- raw_impressions.imp_id [pk]
    served_date <- raw_impressions.served_at [cast, note: "日で集計できるよう、日付に切り詰める"]
    served_hour <- raw_impressions.served_at [function, note: "時間帯で見られるよう、時だけを取り出す", expr: \`hour(raw_impressions.served_at)\`]
    campaign_id <- raw_impressions.campaign_id
    media_id    <- raw_impressions.media_id
    device_type <- raw_impressions.device_type
    cost_yen    <- raw_impressions.cost_micros [calc, note: "百万分の1円の単位を、円に直す", expr: \`raw_impressions.cost_micros / 1000000.0\`]
    currency    <- "JPY" [constant, note: "費用はすべて円。通貨の違うデータと混ぜたときに区別できるよう、明示する"]
    clicked     <- raw_clicks.click_id [case, note: "クリックがあれば1、無ければ0"]
    Note: "表示に、クリックの有無と円の費用を付ける"
  }
}
`;

/** The built tables, so that LINEAGE_TARGET_* is not reported. */
const TARGET_TABLES = `
Table mart_campaign_daily {
  served_date date [pk]
  campaign_id varchar [pk]
  campaign_name varchar
  advertiser_name varchar
  objective_name varchar
  impressions bigint
  clicks bigint
  cost_yen numeric
  conversions bigint
  revenue_yen numeric
  ctr numeric
  cpa numeric
}

Table dwh_impression_fact {
  imp_id varchar [pk]
  served_date date
  served_hour int
  campaign_id varchar
  media_id varchar
  device_type varchar
  cost_yen numeric
  currency varchar
  clicked int
}
`;

const DOC = `${TARGET_TABLES}\n${EXAMPLE_A}\n${EXAMPLE_B}`;

const col = (source: string, column: string) =>
  ({ kind: 'column', source, column }) as const;

const EXPECTED_A: Lineage = {
  name: 'mart_campaign_daily',
  logicalName: 'キャンペーン日次成果を作る',
  note: '日 × キャンペーンの成果をまとめる。表示とコンバージョンは粒度が違うので、それぞれ日 × キャンペーンに揃えてから組み合わせる',
  flow: [
    { from: 1, to: 3 },
    { from: 2, to: 3 },
    { from: 3, to: 'mart_campaign_daily' },
  ],
  processes: [
    {
      no: 1,
      name: 'imp',
      logicalName: '表示を日 × キャンペーンごとにまとめる',
      note: '1回の表示を、日 × キャンペーンに束ねる',
      joins: [],
      columns: [
        { name: 'served_date', sources: [col('dwh_impression_fact', 'served_date')], pk: true },
        { name: 'campaign_id', sources: [col('dwh_impression_fact', 'campaign_id')], pk: true },
        {
          name: 'impressions',
          sources: [{ kind: 'table', source: 'dwh_impression_fact' }],
          transform: 'aggregate',
          note: '表示の回数（行を数える）',
        },
        {
          name: 'clicks',
          sources: [col('dwh_impression_fact', 'clicked')],
          transform: 'aggregate',
          note: 'クリックの有無（0/1）を足して回数にする',
        },
        {
          name: 'cost_yen',
          sources: [col('dwh_impression_fact', 'cost_yen')],
          transform: 'aggregate',
          note: 'その日の費用の合計',
        },
      ],
    },
    {
      no: 2,
      name: 'conv',
      logicalName: 'コンバージョンを日 × キャンペーンごとにまとめる',
      note: 'コンバージョン1件を、日 × キャンペーンに束ねる',
      joins: [],
      columns: [
        {
          name: 'conv_date',
          sources: [col('raw_conversions', 'converted_at')],
          pk: true,
          transform: 'cast',
          note: '日時を日付に切り詰め、表示の日と突き合わせられるようにする',
        },
        { name: 'campaign_id', sources: [col('raw_conversions', 'campaign_id')], pk: true },
        {
          name: 'conversions',
          sources: [{ kind: 'table', source: 'raw_conversions' }],
          transform: 'aggregate',
          note: '成果の件数',
        },
        {
          name: 'revenue_yen',
          sources: [col('raw_conversions', 'revenue_yen')],
          transform: 'aggregate',
          note: 'その日の売上の合計',
        },
      ],
    },
    {
      no: 3,
      logicalName: '名前を付け、成果を寄せて仕上げる',
      note: 'キャンペーンの名前を付け、コンバージョンを寄せて、率と単価を出す',
      joins: [
        {
          left: 'imp',
          right: 'dwh_campaign',
          kind: 'inner',
          note: 'キャンペーンの名前・広告主・目的を付ける。両方にあるキャンペーンだけが残る',
          keys: [
            {
              left: { source: 'imp', column: 'campaign_id' },
              right: { source: 'dwh_campaign', column: 'campaign_id' },
            },
          ],
        },
        {
          left: 'imp',
          right: 'conv',
          kind: 'left',
          note: '表示のある日 × キャンペーンを残し、コンバージョンを寄せる。表示の無い日のコンバージョンは落ちる',
          keys: [
            {
              left: { source: 'imp', column: 'served_date' },
              right: { source: 'conv', column: 'conv_date' },
            },
            {
              left: { source: 'imp', column: 'campaign_id' },
              right: { source: 'conv', column: 'campaign_id' },
            },
          ],
        },
      ],
      columns: [
        { name: 'served_date', sources: [col('imp', 'served_date')] },
        { name: 'campaign_id', sources: [col('imp', 'campaign_id')] },
        { name: 'campaign_name', sources: [col('dwh_campaign', 'campaign_name')] },
        { name: 'advertiser_name', sources: [col('dwh_campaign', 'advertiser_name')] },
        { name: 'objective_name', sources: [col('dwh_campaign', 'objective_name')] },
        { name: 'impressions', sources: [col('imp', 'impressions')] },
        { name: 'clicks', sources: [col('imp', 'clicks')] },
        {
          name: 'cost_yen',
          sources: [col('imp', 'cost_yen')],
          transform: 'function',
          note: '円未満を四捨五入する',
          expr: 'round(imp.cost_yen, 0)',
        },
        {
          name: 'conversions',
          sources: [col('conv', 'conversions')],
          transform: 'coalesce',
          note: 'コンバージョンの無い日は0件として数える',
        },
        {
          name: 'revenue_yen',
          sources: [col('conv', 'revenue_yen')],
          transform: 'coalesce',
          note: 'コンバージョンの無い日は売上0円として数える',
        },
        {
          name: 'ctr',
          sources: [col('imp', 'clicks'), col('imp', 'impressions')],
          transform: 'case',
          note: '表示が0の日は NULL にして、0で割らない',
          expr: 'CASE WHEN imp.impressions = 0 THEN NULL ELSE round(imp.clicks / imp.impressions, 4) END',
        },
        {
          name: 'cpa',
          sources: [col('imp', 'cost_yen'), col('conv', 'conversions')],
          transform: 'case',
          note: 'コンバージョンが0件の日は NULL にして、獲得単価を出さない',
        },
      ],
    },
  ],
};

const EXPECTED_B: Lineage = {
  name: 'dwh_impression_fact',
  logicalName: '表示の事実を作る',
  note: '表示1回ごとに、クリックの有無と円の費用を付ける。1行 = 1回の表示のまま変えない',
  processes: [
    {
      no: 1,
      logicalName: 'クリックと費用を付ける',
      note: '表示に、クリックの有無と円の費用を付ける',
      joins: [
        {
          left: 'raw_impressions',
          right: 'raw_clicks',
          kind: 'left',
          note: 'クリックは表示1回に高々1件。クリックの無い表示も残す',
          keys: [
            {
              left: { source: 'raw_impressions', column: 'imp_id' },
              right: { source: 'raw_clicks', column: 'imp_id' },
            },
          ],
        },
      ],
      columns: [
        { name: 'imp_id', sources: [col('raw_impressions', 'imp_id')], pk: true },
        {
          name: 'served_date',
          sources: [col('raw_impressions', 'served_at')],
          transform: 'cast',
          note: '日で集計できるよう、日付に切り詰める',
        },
        {
          name: 'served_hour',
          sources: [col('raw_impressions', 'served_at')],
          transform: 'function',
          note: '時間帯で見られるよう、時だけを取り出す',
          expr: 'hour(raw_impressions.served_at)',
        },
        { name: 'campaign_id', sources: [col('raw_impressions', 'campaign_id')] },
        { name: 'media_id', sources: [col('raw_impressions', 'media_id')] },
        { name: 'device_type', sources: [col('raw_impressions', 'device_type')] },
        {
          name: 'cost_yen',
          sources: [col('raw_impressions', 'cost_micros')],
          transform: 'calc',
          note: '百万分の1円の単位を、円に直す',
          expr: 'raw_impressions.cost_micros / 1000000.0',
        },
        {
          name: 'currency',
          sources: [{ kind: 'constant', value: 'JPY' }],
          transform: 'constant',
          note: '費用はすべて円。通貨の違うデータと混ぜたときに区別できるよう、明示する',
        },
        {
          name: 'clicked',
          sources: [col('raw_clicks', 'click_id')],
          transform: 'case',
          note: 'クリックがあれば1、無ければ0',
        },
      ],
    },
  ],
};

function parseOk(text: string): Diagram {
  const result = parseAirDMLSafe(text);
  expect(result.success).toBe(true);
  return result.diagram as Diagram;
}

describe('Lineage: 解析', () => {
  it('付録 A・B を警告なしで解析し、期待値と一致する', () => {
    const result = parseAirDMLSafe(DOC);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    expect(result.diagram?.lineages).toStrictEqual([EXPECTED_A, EXPECTED_B]);
  });

  it('Lineage の前のコメントを持つ', () => {
    const d = parseOk(`// 表示の事実\n${EXAMPLE_B}`);
    expect(d.lineages?.[0].leadingComments).toEqual(['表示の事実']);
  });

  it('Lineage を含まない文書の結果に lineages のキーが無い', () => {
    const d = parseOk(TARGET_TABLES);
    expect('lineages' in d).toBe(false);
    expect(d.tables).toHaveLength(2);
  });

  it('予約語を増やしていない', () => {
    for (const word of ['lineage', 'process', 'join', 'left', 'inner', 'cast', 'case', 'expr']) {
      expect(KEYWORDS[word]).toBeUndefined();
    }
  });

  it('Lineage の語を表や列の名前に使った文書を、今までどおり解析する', () => {
    const d = parseOk(`
Table lineage {
  process varchar [pk]
  join int
  left int
  cast varchar
  expr text
  lineage varchar [not null]
}
Table process {
  id int [pk]
}
Ref: lineage.join > process.id
`);
    expect(d.tables.map((t) => t.name)).toEqual(['lineage', 'process']);
    expect(d.tables[0].columns.map((c) => c.name)).toEqual([
      'process',
      'join',
      'left',
      'cast',
      'expr',
      'lineage',
    ]);
    expect(d.references).toHaveLength(1);
    expect('lineages' in d).toBe(false);
  });

  it('工程の中で、Lineage の語や予約語を列の名前に使える', () => {
    const d = parseOk(`
Lineage t {
  Process 1 {
    join <- s.join
    note <- s.note [note: "注記"]
    process <- s
  }
}
`);
    const columns = d.lineages?.[0].processes[0].columns;
    expect(columns?.map((c) => c.name)).toEqual(['join', 'note', 'process']);
    expect(columns?.[2].sources).toEqual([{ kind: 'table', source: 's' }]);
  });

  it('引用符の名前の後に . があれば元の列、無ければ固定値', () => {
    const d = parseOk(`
Lineage t {
  Process 1 {
    a <- "raw.events".user_id
    b <- "固定"
    c <- '固定2'
  }
}
`);
    expect(d.lineages?.[0].processes[0].columns.map((c) => c.sources[0])).toEqual([
      { kind: 'column', source: 'raw.events', column: 'user_id' },
      { kind: 'constant', value: '固定' },
      { kind: 'constant', value: '固定2' },
    ]);
  });

  it('結合のキーを省いた cross を読む', () => {
    const d = parseOk(`
Lineage t {
  Process 1 {
    Join a, b [cross, note: "全組み合わせ"]
    x <- a.x
  }
}
`);
    expect(d.lineages?.[0].processes[0].joins).toEqual([
      { left: 'a', right: 'b', kind: 'cross', note: '全組み合わせ', keys: [] },
    ]);
  });

  it('加工の種類が2つあれば警告し、最初のものを使う', () => {
    const result = parseAirDMLSafe(`
Lineage t {
  Process 1 {
    x <- a.x [cast, calc]
  }
}
`);
    expect(result.success).toBe(true);
    expect(result.warnings?.length).toBe(1);
    expect(result.diagram?.lineages?.[0].processes[0].columns[0].transform).toBe('cast');
  });
});

describe('Lineage: 構文の誤りからの回復', () => {
  it('Lineage の中の誤りでは、その Lineage だけが落ち、前後の Table・Ref は取れる', () => {
    const result = parseAirDMLSafe(`
Table a {
  id int [pk]
}

Lineage broken {
  Process 1 {
    Join a, b [left] {
      a.id b.id
    }
    x <- a.x
  }
}

Table b {
  id int [pk]
}

Lineage ok {
  Process 1 {
    id <- a.id
  }
}

Ref: b.id > a.id
`);
    expect(result.success).toBe(true);
    const d = result.diagram as Diagram;
    expect(d.tables.map((t) => t.name)).toEqual(['a', 'b']);
    expect(d.references).toHaveLength(1);
    expect(d.lineages?.map((l) => l.name)).toEqual(['ok']);
    expect(result.warnings?.length).toBe(1);
    expect(result.warnings?.[0]).toMatch(/^\[9:\d+\]/);
  });

  it('Lineage の外の = は、そのブロックだけを落として警告する（文書全体は失敗しない）', () => {
    const result = parseAirDMLSafe(`
Table a {
  id int [default = 1]
}

Table b {
  id int [pk]
}
`);
    expect(result.success).toBe(true);
    expect(result.diagram?.tables.map((t) => t.name)).toEqual(['b']);
    expect(result.warnings?.length).toBe(1);
    expect(result.warnings?.[0]).toMatch(/^\[3:19\]/);
  });

  it('Table の読み取りが読み飛ばす位置の = も、そのブロックを落として知らせる', () => {
    const result = parseAirDMLSafe(`
Table a {
  id int [pk]
  =
}

Table b {
  id int [pk]
}
`);
    expect(result.success).toBe(true);
    expect(result.diagram?.tables.map((t) => t.name)).toEqual(['b']);
    expect(result.warnings?.length).toBe(1);
    expect(result.warnings?.[0]).toMatch(
      /^\[4:3\].*'=' は Lineage ブロックの中でだけ使えます$/
    );
  });

  it('警告の位置は1回だけ付く', () => {
    const result = parseAirDMLSafe(`
Table a {
  id int
}
x -> y
`);
    expect(result.success).toBe(true);
    expect(result.warnings).toEqual(["[5:1] 予期しないトークンです: 'x'"]);
    const equals = parseAirDMLSafe(`
Table a {
  id int [default = 1]
}
`);
    expect(equals.warnings?.length).toBe(1);
    expect(equals.warnings?.[0]).toMatch(/^\[3:19\] [^[]/);
  });

  it('Lineage の外の <- と -> も、そのブロックだけを落とす', () => {
    const result = parseAirDMLSafe(`
Table a {
  id int <- x
}

Table b {
  id int [pk]
}

Ref: b.id -> a.id

Table c {
  id int
}
`);
    expect(result.success).toBe(true);
    expect(result.diagram?.tables.map((t) => t.name)).toEqual(['b', 'c']);
    expect(result.diagram?.references).toHaveLength(0);
    expect(result.warnings?.length).toBe(2);
  });

  // Lineage を含まない文書の誤りからの回復は、2.2.0 と同じ結果にする。
  // 期待値は、同じ文書を 2.2.0（main）で解析した結果。
  it('lineage という列の後ろの、設定付きの Table・Area を落とさない（2.2.0 と同じ）', () => {
    const result = parseAirDMLSafe(`Table a {
  id int [default: ]
  lineage varchar [not null]
  x int
}

Table b [headercolor: "#FF0000"] {
  id int [pk]
}

Area "z" [color: "#1976D2"] {
  b
}
`);
    expect(result.success).toBe(true);
    expect(result.diagram?.tables.map((t) => t.name)).toEqual(['b']);
    expect(result.diagram?.areas).toHaveLength(1);
    expect(result.warnings).toEqual(['[2:20] 文字列が必要です']);
  });

  it('論理名の付いた lineage という列でも、2.2.0 と同じ結果にする', () => {
    const result = parseAirDMLSafe(`Table a {
  id int [note: 1 2]
  lineage varchar [alias: "系譜"]
  x int
}

Table b [color: "#FF0000"] {
  id int [pk]
}
`);
    expect(result.diagram?.tables.map((t) => t.name)).toEqual(['b']);
    expect(result.warnings).toEqual(['[2:17] 文字列が必要です']);
  });

  it('{ の無い Lineage は Lineage として読まず、2.2.0 と同じ結果にする', () => {
    const result = parseAirDMLSafe(`Lineage x [alias: "a"]

Table b [color: "#FF0000"] {
  id int [pk]
}
`);
    expect(result.diagram?.tables.map((t) => t.name)).toEqual(['b']);
    expect('lineages' in (result.diagram as Diagram)).toBe(false);
    expect(result.warnings).toEqual(["[1:1] 予期しないトークンです: 'Lineage'"]);
  });
});

describe('Lineage: 書き出しと往復', () => {
  it('付録 A・B を解析 → 書き出し → 解析しても、lineages が一致する', () => {
    const first = parseOk(DOC);
    const text = exportToAirDML(first);
    const second = parseAirDMLSafe(text);
    expect(second.success).toBe(true);
    expect(second.warnings).toBeUndefined();
    expect(second.diagram?.lineages).toStrictEqual(first.lineages);
    expect(second.diagram?.tables.map((t) => t.name)).toEqual(
      first.tables.map((t) => t.name)
    );
  });

  it('Process 0 を省いた Lineage は、書き出しでも省く', () => {
    const text = exportToAirDML(parseOk(EXAMPLE_B));
    expect(text).toContain('Lineage dwh_impression_fact [alias: "表示の事実を作る"] {');
    expect(text).not.toContain('Process 0');
  });

  it('式の中のバッククォートと、複数行の Note を往復させる', () => {
    const d = parseOk(`
Lineage t {
  Note: '''
    1行目
    2行目
  '''
  Process 1 {
    x <- a.x [calc, note: "n", expr: \`a.\\\`x\\\` + 1\`]
    Note: "工程"
  }
}
`);
    const again = parseOk(exportToAirDML(d));
    expect(again.lineages).toStrictEqual(d.lineages);
    expect(d.lineages?.[0].processes[0].columns[0].expr).toBe('a.`x` + 1');
  });

  it('Lineage を含まない文書の書き出しに Lineage が出ない', () => {
    expect(exportToAirDML(parseOk(TARGET_TABLES))).not.toContain('Lineage');
  });
});

describe('Lineage: 検査（lintLineages）', () => {
  it('付録 A・B は何も出さない', () => {
    expect(lintLineages(parseOk(DOC))).toEqual([]);
  });

  it('Lineage が無ければ空', () => {
    expect(lintLineages(parseOk(TARGET_TABLES))).toEqual([]);
  });

  const TABLES = `
Table t {
  id int [pk]
  v int
}
Table src {
  id int
  v int
}
`;
  const P = (no: number, extra = '', name = '') =>
    `  Process ${no} ${name} {\n    ${extra}\n    id <- src.id [pk]\n    v <- src.v\n    Note: "n"\n  }\n`;

  const codesOf = (body: string, lineageName = 't'): LineageIssueCode[] =>
    lintLineages(parseOk(`${TABLES}\nLineage ${lineageName} {\n${body}}\n`)).map(
      (i) => i.code
    );

  it('基準の形は何も出さない', () => {
    expect(codesOf(P(1))).toEqual([]);
    expect(codesOf(`  Process 0 {\n    1 -> 2 -> t\n  }\n${P(1)}${P(2)}`)).toEqual([]);
  });

  const cases: [LineageIssueCode, string, string?][] = [
    ['LINEAGE_FLOW_CYCLE', `  Process 0 {\n    1 -> 2\n    2 -> 1\n    2 -> t\n  }\n${P(1)}${P(2)}`],
    ['LINEAGE_FLOW_TARGET', `  Process 0 {\n    1 -> t\n    2 -> t\n  }\n${P(1)}${P(2)}`],
    ['LINEAGE_FLOW_UNKNOWN', `  Process 0 {\n    5 -> 1\n    1 -> t\n  }\n${P(1)}`],
    ['LINEAGE_PROCESS_NOT_IN_FLOW', `  Process 0 {\n    1 -> t\n  }\n${P(1)}${P(2)}`],
    ['LINEAGE_FLOW_OMITTED', `${P(1)}${P(2)}`],
    ['LINEAGE_DUPLICATE', `  Process 0 {\n    1 -> t\n  }\n${P(1)}${P(1)}`],
    ['LINEAGE_NAME_CONFLICT', P(1, '', 'src')],
    [
      'LINEAGE_FLOW_MISSING',
      `  Process 0 {\n    2 -> 1\n    1 -> t\n  }\n${P(1, '', 'a')}  Process 2 {\n    id <- a.id [pk]\n    v <- a.v\n    Note: "n"\n  }\n`,
    ],
    [
      'LINEAGE_JOIN_KIND_MISSING',
      P(1, 'Join src, src2 [note: "j"] {\n      src.id = src2.id\n    }'),
    ],
    ['LINEAGE_NOTE_MISSING', `  Process 1 {\n    id <- src.id [pk]\n    v <- src.v\n  }\n`],
    ['LINEAGE_TARGET_TABLE_MISSING', P(1), 'u'],
    ['LINEAGE_TARGET_COLUMNS', `  Process 1 {\n    id <- src.id [pk]\n    Note: "n"\n  }\n`],
  ];

  for (const [code, body, lineageName] of cases) {
    it(`${code} だけを出す`, () => {
      expect(codesOf(body, lineageName)).toEqual([code]);
    });
  }

  it('同じ名前の Lineage を LINEAGE_DUPLICATE で知らせる', () => {
    const issues = lintLineages(
      parseOk(`${TABLES}\nLineage t {\n${P(1)}}\nLineage t {\n${P(1)}}\n`)
    );
    expect(issues.map((i) => i.code)).toEqual(['LINEAGE_DUPLICATE']);
  });

  it('知らせには重さ・Lineage・工程・列が付く', () => {
    const issues = lintLineages(
      parseOk(`${TABLES}\nLineage t {\n  Process 1 {\n    id <- src.id [pk]\n    v <- src.v [calc]\n    Note: "n"\n  }\n}\n`)
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'LINEAGE_NOTE_MISSING',
        severity: 'warning',
        lineage: 't',
        process: 1,
        column: 'v',
      }),
    ]);
  });
});

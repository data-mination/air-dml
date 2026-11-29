/**
 * Several files combined by the file name prefix (T-006)
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import * as airDml from '../src/index';
import {
  parseAirDMLFiles,
  parseAirDMLSafe,
  lintLineages,
} from '../src/index';
import type {
  AirDMLFile,
  Diagram,
  ParseAirDMLFilesOptions,
} from '../src/index';

const DIAGRAM_ID = 'diagram-test';

/** The parts of a Diagram that must match (no timestamps) */
function shape(diagram: Diagram | undefined) {
  expect(diagram).toBeDefined();
  const d = diagram as Diagram;
  return {
    id: d.id,
    name: d.name,
    project: d.project,
    database: d.database,
    note: d.note,
    tables: d.tables,
    references: d.references,
    areas: d.areas,
    lineages: d.lineages,
  };
}

const PROJECT = `Project "Sales" {
  database_type: "PostgreSQL"
  Note: "sales model"
}
`;

const CUSTOMERS = `
Table customers [alias: "顧客"] {
  id integer [pk]
  name varchar(100) [not null]
}
`;

const ORDERS = `
Table orders [alias: "受注"] {
  id integer [pk]
  customer_id integer [not null]
  amount_yen bigint
}
`;

const MART = `
Table mart_sales [alias: "顧客別売上"] {
  customer_id integer [pk]
  customer_name varchar(100)
  sales_yen bigint
}
`;

const REF = `
Ref: orders.customer_id > customers.id
`;

const AREA_CORE_1 = `
Area "core" [color: "#1976D2", pos_x: 10, pos_y: 20] {
  customers

  CommonColumns: [
    created_at timestamp [not null]
  ]
}
`;

const AREA_CORE_2 = `
Area "core" {
  orders

  CommonColumns: [
    updated_at timestamp [not null]
  ]
}
`;

const AREA_CORE_SINGLE = `
Area "core" [color: "#1976D2", pos_x: 10, pos_y: 20] {
  customers
  orders

  CommonColumns: [
    created_at timestamp [not null]
    updated_at timestamp [not null]
  ]
}
`;

const AREA_MART = `
Area "mart" {
  mart_sales
}
`;

const LINEAGE = `
Lineage mart_sales [alias: "顧客別売上を作る"] {
  Note: "1行 = 顧客"

  Process 1 {
    Join orders, customers [inner, note: "顧客の名前を付ける"] {
      orders.customer_id = customers.id
    }

    customer_id   <- orders.customer_id [pk]
    customer_name <- customers.name
    sales_yen     <- orders.amount_yen [aggregate, note: "受注金額の合計"]
    Note: "受注を顧客ごとに束ねる"
  }
}
`;

/** Text the lexer cannot read (an unterminated string) */
const BROKEN = 'Table t {\n  a int [note: "open\n';

describe('parseAirDMLFiles: entry point', () => {
  it('is exported from the package entry with its types', () => {
    expect(typeof airDml.parseAirDMLFiles).toBe('function');
    const files: AirDMLFile[] = [{ name: 'Sales.aml', text: PROJECT }];
    const options: ParseAirDMLFilesOptions = { project: 'Sales', diagramId: 'x' };
    const result = parseAirDMLFiles(files, options);
    expect(result.success).toBe(true);
    expect(result.diagram?.id).toBe('x');
  });
});

describe('parseAirDMLFiles: a model split into files', () => {
  const single = PROJECT + CUSTOMERS + ORDERS + MART + REF + AREA_CORE_SINGLE + AREA_MART + LINEAGE;
  const files: AirDMLFile[] = [
    { name: 'Sales.customers.aml', text: PROJECT + CUSTOMERS + AREA_CORE_1 },
    // Ref and Area point to customers in another file; no Project here
    { name: 'Sales.orders.aml', text: ORDERS + REF + AREA_CORE_2 },
    { name: 'Sales.mart.aml', text: PROJECT + MART + AREA_MART },
    // Lineage only, without Project: the built table and the source tables
    // are in other files
    { name: 'Sales.lineage.aml', text: LINEAGE },
  ];

  it('gives the same tables, Ref, Area and Lineage as one file', () => {
    const one = parseAirDMLSafe(single, DIAGRAM_ID);
    expect(one.success).toBe(true);
    expect(one.warnings).toBeUndefined();

    const many = parseAirDMLFiles(files, { diagramId: DIAGRAM_ID });
    expect(many.success).toBe(true);
    expect(many.error).toBeUndefined();
    expect(many.warnings).toBeUndefined();
    expect(shape(many.diagram)).toEqual(shape(one.diagram));
  });

  it('marks the FK column of a Ref that points to another file', () => {
    const many = parseAirDMLFiles(files);
    const orders = many.diagram!.tables.find((t) => t.name === 'orders')!;
    expect(orders.columns.find((c) => c.name === 'customer_id')!.fk).toBe(true);
    expect(many.diagram!.references).toHaveLength(1);
    expect(many.diagram!.references[0].toTable).toBe('table-customers');
  });

  it('has no lintLineages error', () => {
    const many = parseAirDMLFiles(files);
    const issues = lintLineages(many.diagram!);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues).toEqual([]);
  });
});

describe('parseAirDMLFiles: choosing files by the file name prefix', () => {
  it('reads only the files of options.project; other files are not read', () => {
    const result = parseAirDMLFiles(
      [
        { name: 'Sales.customers.aml', text: PROJECT + CUSTOMERS },
        // Not read, so its lexer error does not fail the call
        { name: 'other.broken.aml', text: BROKEN },
        { name: 'Sales.orders.aml', text: ORDERS },
      ],
      { project: 'Sales' }
    );
    expect(result.success).toBe(true);
    expect(result.diagram!.tables.map((t) => t.name)).toEqual([
      'customers',
      'orders',
    ]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0].startsWith('other.broken.aml: ')).toBe(true);
    expect(result.warnings![0]).toContain('"other"');
    expect(result.warnings![0]).toContain('"Sales"');
  });

  it('compares the prefix with upper and lower case as written', () => {
    const result = parseAirDMLFiles(
      [
        { name: 'Sales.aml', text: PROJECT + CUSTOMERS },
        { name: 'sales.orders.aml', text: ORDERS },
      ],
      { project: 'Sales' }
    );
    expect(result.success).toBe(true);
    expect(result.diagram!.tables.map((t) => t.name)).toEqual(['customers']);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0].startsWith('sales.orders.aml: ')).toBe(true);
  });

  it('fails when options.project is omitted and there are two prefixes', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: PROJECT + CUSTOMERS },
      { name: 'Other.b.aml', text: ORDERS },
    ]);
    expect(result.success).toBe(false);
    expect(result.diagram).toBeUndefined();
    expect(result.error).toContain('"Sales"');
    expect(result.error).toContain('"Other"');
    expect(result.error).toContain('Sales.a.aml');
    expect(result.error).toContain('Other.b.aml');
  });

  it('fails when no file has the prefix of options.project', () => {
    const result = parseAirDMLFiles([{ name: 'Sales.aml', text: PROJECT }], {
      project: 'Missing',
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('"Missing"');
    expect(result.error).toContain('"Sales"');
    expect(result.error).toContain('Sales.aml');
  });

  it('fails when there is no file', () => {
    expect(parseAirDMLFiles([]).success).toBe(false);
    expect(parseAirDMLFiles([], { project: 'Sales' }).success).toBe(false);
  });

  it('uses the file name after the last / or \\ of a path', () => {
    const result = parseAirDMLFiles([
      { name: 'models/v1.0/Sales.customers.aml', text: PROJECT + CUSTOMERS },
      { name: 'C:\\models\\v2.x\\Sales.aml', text: ORDERS },
      { name: 'Sales', text: MART },
    ]);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    expect(result.diagram!.tables.map((t) => t.name)).toEqual([
      'customers',
      'orders',
      'mart_sales',
    ]);
  });
});

describe('parseAirDMLFiles: Project', () => {
  it('combines files without Project; the first written Project gives the name', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: CUSTOMERS },
      { name: 'Sales.b.aml', text: PROJECT + ORDERS },
      { name: 'Sales.c.aml', text: MART },
    ]);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    expect(result.diagram!.project).toBe('Sales');
    expect(result.diagram!.name).toBe('Sales');
    expect(result.diagram!.note).toBe('sales model');
    expect(result.diagram!.tables.map((t) => t.name)).toEqual([
      'customers',
      'orders',
      'mart_sales',
    ]);
  });

  it('uses the prefix as the Project name when no file writes Project', () => {
    const result = parseAirDMLFiles([
      { name: 'shop.core.aml', text: CUSTOMERS },
      { name: 'shop.aml', text: ORDERS },
    ]);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    expect(result.diagram!.project).toBe('shop');
    expect(result.diagram!.name).toBe('shop');
    // The default database type, as parseAirDMLSafe without Project
    expect(result.diagram!.database).toBe(parseAirDMLSafe(CUSTOMERS).diagram!.database);
  });

  it('warns, with the file name, when Project differs from the prefix, and still combines', () => {
    const result = parseAirDMLFiles([
      { name: 'shop.raw.aml', text: 'Project "Store" {}\n' + CUSTOMERS },
      { name: 'shop.mart.aml', text: 'Project "shop" {}\n' + ORDERS },
    ]);
    expect(result.success).toBe(true);
    expect(result.diagram!.tables.map((t) => t.name)).toEqual([
      'customers',
      'orders',
    ]);
    // The first file that writes Project gives the name
    expect(result.diagram!.project).toBe('Store');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0].startsWith('shop.raw.aml: ')).toBe(true);
    expect(result.warnings![0]).toContain('"Store"');
    expect(result.warnings![0]).toContain('"shop"');
  });

  it('warns when database_type or Note differ, and uses the earlier one', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: 'Project "Sales" {\n  database_type: "PostgreSQL"\n}\n' },
      {
        name: 'Sales.b.aml',
        text: 'Project "Sales" {\n  database_type: "MySQL"\n  Note: "later note"\n}\n',
      },
      { name: 'Sales.c.aml', text: 'Project "Sales" {\n  Note: "other note"\n}\n' },
    ]);
    expect(result.success).toBe(true);
    expect(result.diagram!.database).toBe('PostgreSQL');
    // Note written first in Sales.b.aml
    expect(result.diagram!.note).toBe('later note');
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings![0].startsWith('Sales.b.aml: ')).toBe(true);
    expect(result.warnings![0]).toContain('database_type');
    expect(result.warnings![0]).toContain('Sales.a.aml');
    expect(result.warnings![1].startsWith('Sales.c.aml: ')).toBe(true);
    expect(result.warnings![1]).toContain('Note');
    expect(result.warnings![1]).toContain('Sales.b.aml');
  });
});

describe('parseAirDMLFiles: tables', () => {
  it('fails when two files have a table of the same name', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: PROJECT + CUSTOMERS },
      { name: 'Sales.b.aml', text: ORDERS },
      { name: 'Sales.c.aml', text: CUSTOMERS },
    ]);
    expect(result.success).toBe(false);
    expect(result.diagram).toBeUndefined();
    expect(result.error).toContain('customers');
    expect(result.error).toContain('Sales.a.aml');
    expect(result.error).toContain('Sales.c.aml');
    expect(result.error).not.toContain('Sales.b.aml');
  });

  it('keeps the tables in file order and in written order', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.b.aml', text: PROJECT + ORDERS + MART },
      { name: 'Sales.a.aml', text: CUSTOMERS },
    ]);
    expect(result.diagram!.tables.map((t) => t.name)).toEqual([
      'orders',
      'mart_sales',
      'customers',
    ]);
  });
});

describe('parseAirDMLFiles: Area', () => {
  it('combines Areas of the same name, tables in file order', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: PROJECT + CUSTOMERS + AREA_CORE_1 },
      { name: 'Sales.b.aml', text: ORDERS + AREA_CORE_2 },
    ]);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    const areas = result.diagram!.areas!;
    expect(areas).toHaveLength(1);
    expect(areas[0].tables).toEqual(['table-customers', 'table-orders']);
    expect(areas[0].commonColumns!.map((c) => c.name)).toEqual([
      'created_at',
      'updated_at',
    ]);
    for (const table of result.diagram!.tables) {
      expect(table.areaIds).toEqual(['area-core']);
    }
  });

  it('warns with the file names when attributes differ, and uses the earlier one', () => {
    const result = parseAirDMLFiles([
      {
        name: 'Sales.a.aml',
        text:
          PROJECT +
          CUSTOMERS +
          `Area "core" [color: "#111111", width: 300] {
  customers
  Note: "first"
}`,
      },
      {
        name: 'Sales.b.aml',
        text:
          ORDERS +
          `Area "core" [color: "#222222", width: 300, height: 200] {
  orders
  customers
  Note: "second"
}`,
      },
    ]);
    expect(result.success).toBe(true);
    const area = result.diagram!.areas![0];
    expect(area.color).toBe('#111111');
    expect(area.note).toBe('first');
    // Written only in the later file: taken without a warning
    expect(area.height).toBe(200);
    // A table already in the Area is not added again
    expect(area.tables).toEqual(['table-customers', 'table-orders']);

    expect(result.warnings).toHaveLength(2);
    const [color, note] = result.warnings!;
    expect(color.startsWith('Sales.b.aml: ')).toBe(true);
    expect(color).toContain('"core"');
    expect(color).toContain('color');
    expect(color).toContain('Sales.a.aml');
    expect(note.startsWith('Sales.b.aml: ')).toBe(true);
    expect(note).toContain('Note');
    expect(note).toContain('Sales.a.aml');
  });

  it('takes every same-named Area of a later file into the earlier one', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: PROJECT + CUSTOMERS + 'Area "core" {\n  customers\n}\n' },
      {
        name: 'Sales.b.aml',
        text:
          ORDERS +
          MART +
          'Area "core" [color: "#111111"] {\n  orders\n}\nArea "core" [color: "#222222"] {\n  mart_sales\n}\n',
      },
    ]);
    const areas = result.diagram!.areas!;
    expect(areas).toHaveLength(1);
    expect(areas[0].tables).toEqual([
      'table-customers',
      'table-orders',
      'table-mart_sales',
    ]);
    expect(areas[0].color).toBe('#111111');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0]).toMatch(/^Sales\.b\.aml: Area "core" の color /);
  });

  it('uses the earlier CommonColumns column of the same name', () => {
    const result = parseAirDMLFiles([
      {
        name: 'Sales.a.aml',
        text: PROJECT + `Area "core" {
  CommonColumns: [
    created_at timestamp [not null]
  ]
}`,
      },
      {
        name: 'Sales.b.aml',
        text: `Area "core" {
  CommonColumns: [
    created_at date
    deleted_at timestamp
  ]
}`,
      },
    ]);
    const columns = result.diagram!.areas![0].commonColumns!;
    expect(columns.map((c) => [c.name, c.type, c.notNull])).toEqual([
      ['created_at', 'timestamp', true],
      ['deleted_at', 'timestamp', undefined],
    ]);
  });
});

describe('parseAirDMLFiles: errors and warnings of each file', () => {
  it('puts the file name before a parse warning, with the position once', () => {
    const text = PROJECT + CUSTOMERS + 'Table broken {\n  a <- b\n}\n';
    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: PROJECT },
      { name: 'Sales.b.aml', text },
    ]);
    expect(result.success).toBe(true);
    const single = parseAirDMLSafe(text);
    expect(single.warnings).toHaveLength(1);
    expect(result.warnings).toEqual(single.warnings!.map((w) => `Sales.b.aml: ${w}`));
    expect(result.warnings![0]).toMatch(/^Sales\.b\.aml: \[\d+:\d+\] /);
    expect(result.warnings![0].match(/\[\d+:\d+\]/g)).toHaveLength(1);
  });

  it('fails with the file name when a chosen file cannot be tokenized', () => {
    const single = parseAirDMLSafe(PROJECT + BROKEN);
    expect(single.success).toBe(false);

    const result = parseAirDMLFiles([
      { name: 'Sales.a.aml', text: PROJECT },
      { name: 'Sales.bad.aml', text: PROJECT + BROKEN },
    ]);
    expect(result.success).toBe(false);
    expect(result.diagram).toBeUndefined();
    expect(result.error).toBe(`Sales.bad.aml: ${single.error}`);

    // Also with one file
    const one = parseAirDMLFiles([{ name: 'one.aml', text: PROJECT + BROKEN }]);
    expect(one.error).toBe(`one.aml: ${single.error}`);
  });
});

describe('parseAirDMLFiles: Lineage', () => {
  it('leaves Lineages that build the same table to lintLineages (LINEAGE_DUPLICATE)', () => {
    const result = parseAirDMLFiles([
      { name: 'Sales.tables.aml', text: PROJECT + CUSTOMERS + ORDERS + MART },
      { name: 'Sales.l1.aml', text: LINEAGE },
      { name: 'Sales.l2.aml', text: LINEAGE },
    ]);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    expect(result.diagram!.lineages).toHaveLength(2);
    const codes = lintLineages(result.diagram!).map((i) => i.code);
    expect(codes).toContain('LINEAGE_DUPLICATE');
  });
});

describe('parseAirDMLFiles: one file', () => {
  const texts: [string, string][] = [
    ['tables, Ref, Area and Lineage', PROJECT + CUSTOMERS + ORDERS + MART + REF + AREA_CORE_SINGLE + AREA_MART + LINEAGE],
    ['two tables of the same name in one file', PROJECT + CUSTOMERS + CUSTOMERS],
    ['two Areas of the same name in one file', PROJECT + CUSTOMERS + ORDERS + AREA_CORE_1 + AREA_CORE_2],
    ['comments and a warning', '// head\n' + PROJECT + '// c\n' + CUSTOMERS + 'Ref: a.b = c.d\n'],
  ];

  for (const [label, text] of texts) {
    it(`gives the same Diagram as parseAirDMLSafe: ${label}`, () => {
      const single = parseAirDMLSafe(text, DIAGRAM_ID);
      const files = parseAirDMLFiles([{ name: 'Sales.aml', text }], {
        diagramId: DIAGRAM_ID,
      });
      expect(single.success).toBe(true);
      expect(files.success).toBe(true);
      expect(shape(files.diagram)).toEqual(shape(single.diagram));
      expect(files.warnings).toEqual(single.warnings?.map((w) => `Sales.aml: ${w}`));
    });
  }

  it('generates the Diagram id as parseAirDMLSafe does', () => {
    const result = parseAirDMLFiles([{ name: 'Sales.aml', text: PROJECT }]);
    expect(result.diagram!.id).toMatch(/^diagram-\d+$/);
  });
});

describe('SPECIFICATION.md 2.7: the example', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const spec = readFileSync(resolve(here, '../SPECIFICATION.md'), 'utf8');
  const start = spec.indexOf('### 2.7 複数のファイル');
  const end = spec.indexOf('## 3. 完全な例');
  const section = spec.slice(start, end);
  const files: AirDMLFile[] = [];
  const pattern = /\*\*`([\w.-]+\.aml)`\*\*[^\n]*\n+```airdml\n([\s\S]*?)```/g;
  for (const m of section.matchAll(pattern)) {
    files.push({ name: m[1], text: m[2] });
  }

  it('has the section and four files', () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(files.map((f) => f.name)).toEqual([
      'sales.customers.aml',
      'sales.orders.aml',
      'sales.mart.aml',
      'sales.lineage.aml',
    ]);
  });

  it('reads with no warning and no lintLineages issue', () => {
    const result = parseAirDMLFiles(files);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeUndefined();
    const diagram = result.diagram!;
    expect(diagram.project).toBe('sales');
    expect(diagram.tables.map((t) => t.name)).toEqual([
      'customers',
      'orders',
      'mart_customer_monthly',
    ]);
    const core = diagram.areas!.find((a) => a.name === '基幹')!;
    expect(core.tables).toEqual(['table-customers', 'table-orders']);
    expect(diagram.areas).toHaveLength(2);
    expect(diagram.references).toHaveLength(1);
    expect(diagram.lineages).toHaveLength(1);
    const issues = lintLineages(diagram);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues).toEqual([]);
  });
});

/**
 * AIR-DML Type Definitions
 * AI-Ready Data Modeling Language - Extended DBML specification
 */

/**
 * Position coordinates on canvas
 */
export interface Position {
  x: number;
  y: number;
}

/**
 * Column data types
 * Supports multiple database types (PostgreSQL, MySQL, Oracle, SQL Server, SQLite, BigQuery)
 */
export type DataType =
  | 'integer'
  | 'bigint'
  | 'smallint'
  | 'serial'
  | 'bigserial'
  | 'varchar'
  | 'text'
  | 'char'
  | 'boolean'
  | 'date'
  | 'timestamp'
  | 'timestamptz'
  | 'time'
  | 'json'
  | 'jsonb'
  | 'uuid'
  | 'decimal'
  | 'numeric'
  | 'real'
  | 'double precision'
  | 'bytea'
  | string; // Custom types

/**
 * Column definition
 */
export interface Column {
  /** Column name (physical name) */
  name: string;

  /** Logical name (e.g., Japanese, human-readable) - AIR-DML extension */
  logicalName?: string;

  /** Data type */
  type: DataType;

  /** Type parameters (e.g., 255 in varchar(255)) */
  typeParams?: string;

  /** Primary Key constraint */
  pk?: boolean;

  /** Foreign Key constraint */
  fk?: boolean;

  /** Unique constraint */
  unique?: boolean;

  /** Not Null constraint */
  notNull?: boolean;

  /** Auto increment (AUTO_INCREMENT) */
  increment?: boolean;

  /** Note or description */
  note?: string;

  /** Hidden from canvas display - AIR-DML extension */
  hidden?: boolean;

  /** Marks column as deprecated/unused in production - Canvas non-display @since 2.1.15 */
  obsolete?: boolean;

  /** Categorical/enum values (e.g., "1=承認済/2=ブロック") - AIR-DML extension */
  values?: string;

  /** Default value - AIR-DML extension */
  defaultValue?: string;

  /** Leading comments (comments immediately before this element) - AIR-DML extension */
  leadingComments?: string[];
}

/**
 * Table definition
 */
export interface Table {
  /** Table ID (unique identifier) */
  id: string;

  /** Table name (physical name) */
  name: string;

  /** Logical name (e.g., Japanese, human-readable) - AIR-DML extension */
  logicalName?: string;

  /** Column list */
  columns: Column[];

  /** Table header color - AIR-DML extension */
  color?: string;

  /** Position on canvas - AIR-DML extension */
  pos?: Position;

  /** Area IDs this table belongs to - AIR-DML extension */
  areaIds?: string[];

  /** Note or description */
  note?: string;

  /** Leading comments (comments immediately before this table) - AIR-DML extension */
  leadingComments?: string[];
}

/**
 * Relationship cardinality
 */
export type Cardinality = '1' | 'n' | '0..1' | '1..n' | '0..n';

/**
 * Relationship type
 */
export type RelationshipType =
  | 'one-to-one' // 1:1
  | 'one-to-many' // 1:n
  | 'many-to-one' // n:1
  | 'many-to-many' // n:n
  | 'any' // AI inference (undetermined) - AIR-DML extension
  | 'ai-inferred'; // AI inference (alias for 'any')

/**
 * Reference (foreign key relationship)
 */
export interface Reference {
  /** Reference ID */
  id: string;

  /** Source table name */
  fromTable: string;

  /** Source column name */
  fromColumn: string;

  /** Target table name */
  toTable: string;

  /** Target column name */
  toColumn: string;

  /** Relationship type */
  type?: RelationshipType;

  /** Source cardinality */
  fromCardinality?: Cardinality;

  /** Target cardinality */
  toCardinality?: Cardinality;

  /** Swap edge direction - AIR-DML extension */
  swapEdge?: boolean;

  /** Note */
  note?: string;

  /** Leading comments (comments immediately before this reference) - AIR-DML extension */
  leadingComments?: string[];
}

/**
 * Area (table grouping) - AIR-DML extension
 * Represents bounded contexts in Domain-Driven Design
 * Can represent: subject areas, systems, ODS-DWH-MART layers, functional domains, etc.
 */
export interface Area {
  /** Area ID */
  id: string;

  /** Area name */
  name: string;

  /** Area color */
  color?: string;

  /** Position on canvas */
  pos?: Position;

  /** Area width */
  width?: number;

  /** Area height */
  height?: number;

  /** Label horizontal position */
  labelHorizontal?: 'left' | 'center' | 'right';

  /** Label vertical position */
  labelVertical?: 'top' | 'center' | 'bottom';

  /** Database type for this area (supports polyglot persistence) */
  databaseType?: 'PostgreSQL' | 'MySQL' | 'SQLite' | 'SQL Server' | 'Oracle' | 'BigQuery' | 'Redshift' | 'Snowflake' | string;

  /** Common columns for all tables in this area (e.g., created_at, updated_at) */
  commonColumns?: Column[];

  /** Note or description */
  note?: string;

  /** Leading comments (comments immediately before this area) - AIR-DML extension */
  leadingComments?: string[];

  /** Table IDs belonging to this area */
  tables?: string[];
}

/**
 * `Process 0` edge: process number → process number, or the last process →
 * the built table (`to` is then the Lineage name) - AIR-DML extension (T-002)
 */
export interface LineageFlowEdge {
  from: number | string;
  to: number | string;
}

/** Join kind in a Lineage process */
export type LineageJoinKind = 'inner' | 'left' | 'right' | 'full' | 'cross';

/** `source.column` reference in a Lineage */
export interface LineageColumnRef {
  /** Table name or process name */
  source: string;
  column: string;
}

/** Join in a Lineage process */
export interface LineageJoin {
  left: string;
  right: string;
  /** undefined when not written (lintLineages reports it) */
  kind?: LineageJoinKind;
  note?: string;
  keys: { left: LineageColumnRef; right: LineageColumnRef }[];
}

/** Where a built column comes from */
export type LineageSource =
  | { kind: 'column'; source: string; column: string }
  | { kind: 'table'; source: string }
  | { kind: 'constant'; value: string };

/** Kind of transformation applied to a built column */
export type LineageTransform =
  | 'aggregate'
  | 'cast'
  | 'calc'
  | 'function'
  | 'case'
  | 'coalesce'
  | 'constant';

/** A built column in a Lineage process */
export interface LineageColumn {
  name: string;
  sources: LineageSource[];
  /** Decides one row of the process */
  pk?: boolean;
  /** undefined = copied as is */
  transform?: LineageTransform;
  note?: string;
  /** Optional expression; not checked */
  expr?: string;
}

/** One process (step) in a Lineage */
export interface LineageProcess {
  no: number;
  /** Name used to refer to this process's columns from other processes */
  name?: string;
  logicalName?: string;
  note?: string;
  joins: LineageJoin[];
  columns: LineageColumn[];
}

/**
 * How one table is built - AIR-DML extension (T-002)
 */
export interface Lineage {
  /** The built table's name */
  name: string;
  logicalName?: string;
  note?: string;
  /** `Process 0`. undefined when omitted (one process: `1 -> name`) */
  flow?: LineageFlowEdge[];
  /** In written order (`Process 0` excluded) */
  processes: LineageProcess[];
  /** Leading comments (comments immediately before this block) */
  leadingComments?: string[];
}

/**
 * Diagram definition
 */
export interface Diagram {
  /** Diagram ID */
  id: string;

  /** Diagram name */
  name: string;

  /** Project name */
  project?: string;

  /** Default database type */
  database?: 'PostgreSQL' | 'MySQL' | 'SQLite' | 'SQL Server' | 'Oracle' | 'BigQuery' | 'Redshift' | 'Snowflake' | string;

  /** Table list */
  tables: Table[];

  /** Reference list */
  references: Reference[];

  /** Lineage list - AIR-DML extension (T-002). Absent when the text has none */
  lineages?: Lineage[];

  /** Area list - AIR-DML extension */
  areas?: Area[];

  /** Created timestamp */
  createdAt?: string;

  /** Updated timestamp */
  updatedAt?: string;

  /** Note */
  note?: string;
}

/**
 * Parse result from AIR-DML string to Diagram object
 */
export interface ParseResult {
  /** Parse success flag */
  success: boolean;

  /** Diagram data */
  diagram?: Diagram;

  /** Error message */
  error?: string;

  /** Warning messages */
  warnings?: string[];
}

/**
 * One AIR-DML file given to parseAirDMLFiles (T-006)
 */
export interface AirDMLFile {
  /**
   * File name, shown in errors and warnings (a path is fine). Its prefix
   * (the part after the last `/` or `\` and before the first `.`, e.g. `shop`
   * for `models/shop.raw.aml`) decides which files are combined.
   */
  name: string;

  /** AIR-DML text of the file */
  text: string;
}

/**
 * Options of parseAirDMLFiles (T-006)
 */
export interface ParseAirDMLFilesOptions {
  /**
   * File name prefix to combine: only the files with this prefix are read and
   * combined (case-sensitive). When omitted, every file must have the same
   * prefix.
   */
  project?: string;

  /** Diagram ID (generated if not provided, as in parseAirDMLSafe) */
  diagramId?: string;
}

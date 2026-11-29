/**
 * AIR-DML (AI-Ready Data Modeling Language)
 * Extended DBML parser for AI-driven development
 *
 * @packageDocumentation
 */

export {
  parseAirDML,
  parseAirDMLSafe,
  exportToAirDML,
  ParseError,
  LexerError,
} from './parser/index.js';
export { parseAirDMLFiles } from './parser/multi-file.js';
export {
  getDataTypesForDatabase,
  getMergedDataTypes,
  DATABASE_TYPES,
  type DatabaseType,
} from './database-types.js';
export type {
  Diagram,
  Table,
  Column,
  Reference,
  Area,
  DataType,
  RelationshipType,
  Cardinality,
  Position,
  ParseResult,
  AirDMLFile,
  ParseAirDMLFilesOptions,
  Lineage,
  LineageFlowEdge,
  LineageProcess,
  LineageJoin,
  LineageJoinKind,
  LineageColumnRef,
  LineageColumn,
  LineageSource,
  LineageTransform,
} from './types/index.js';
export {
  lintLineages,
  type LineageIssue,
  type LineageIssueCode,
} from './lineage/lint.js';

/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module 'sql.js' {
  export interface SqlValue {}
  export interface QueryExecResult {
    columns: string[];
    values: SqlValue[][];
  }
  export interface Statement {
    bind: (values?: unknown[]) => boolean;
    step: () => boolean;
    get: () => unknown[];
    reset: () => void;
    free: () => boolean;
  }
  export class Database {
    constructor(data?: ArrayLike<number> | Buffer | null);
    exec: (sql: string) => QueryExecResult[];
    prepare: (sql: string) => Statement;
    close: () => void;
  }
  export interface SqlJsStatic {
    Database: typeof Database;
  }
  export default function initSqlJs(config?: {
    locateFile?: (file: string, prefix?: string) => string;
  }): Promise<SqlJsStatic>;
}

/**
 * expo-sqlite 驱动：Android / iOS 走原生 SQLite，Web 走 wasm（需 COOP/COEP 头，见 metro.config.js）。
 */
import * as SQLite from 'expo-sqlite';

import type { SqlDriver, SqlValue } from './driver';

/**
 * 打开（或创建）应用数据库。
 */
export async function openExpoDriver(name = 'library.db'): Promise<SqlDriver> {
  const db = await SQLite.openDatabaseAsync(name);

  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  return {
    exec: (sql) => db.execAsync(sql),
    all: <T>(sql: string, params: SqlValue[] = []) => db.getAllAsync<T>(sql, params),
    get: async <T>(sql: string, params: SqlValue[] = []) => (await db.getFirstAsync<T>(sql, params)) ?? null,
    run: async (sql, params = []) => {
      const result = await db.runAsync(sql, params);

      return { lastId: result.lastInsertRowId, changes: result.changes };
    },
    transaction: (task) => db.withTransactionAsync(task),
  };
}

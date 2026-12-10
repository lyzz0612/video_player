/**
 * node:sqlite 驱动：单元测试与将来的网页版服务端使用。
 */
import { DatabaseSync } from 'node:sqlite';

import type { SqlDriver, SqlValue } from './driver';

/**
 * 打开数据库文件；传 ':memory:' 得到内存库。
 */
export function openNodeDriver(file = ':memory:'): SqlDriver {
  const db = new DatabaseSync(file);

  db.exec('PRAGMA foreign_keys = ON;');

  return {
    exec: async (sql) => {
      db.exec(sql);
    },
    all: async <T>(sql: string, params: SqlValue[] = []) => db.prepare(sql).all(...params) as T[],
    get: async <T>(sql: string, params: SqlValue[] = []) => (db.prepare(sql).get(...params) as T | undefined) ?? null,
    run: async (sql, params = []) => {
      const result = db.prepare(sql).run(...params);

      return { lastId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    transaction: async (task) => {
      db.exec('BEGIN');

      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        // 任一步失败整体回滚
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

/**
 * 数据库驱动接口。core 只依赖它，App 用 expo-sqlite，测试和服务端用 node:sqlite。
 */
export type SqlValue = string | number | null;

export interface SqlDriver {
  /** 执行多条无参语句（建表等） */
  exec(sql: string): Promise<void>;
  /** 查询多行 */
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** 查询单行，没有返回 null */
  get<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  /** 写入，返回自增 id 与影响行数 */
  run(sql: string, params?: SqlValue[]): Promise<{ lastId: number; changes: number }>;
  /** 在事务里执行 */
  transaction(task: () => Promise<void>): Promise<void>;
}

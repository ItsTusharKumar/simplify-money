export type Param = string | number | null;

export interface Queries {
  run(sql: string, params?: Param[]): Promise<void>;
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
}

/** The little of SQLite we use. The app backs it with expo-sqlite, the tests with sql.js. */
export interface Db extends Queries {
  /** All or nothing, and nothing else runs in between. */
  transaction<T>(work: (tx: Queries) => Promise<T>): Promise<T>;
}

/** Runs jobs strictly one after another. */
export function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const result = tail.then(job, job);
    tail = result.catch(() => {});
    return result;
  };
}

/** Builds a Db from one raw connection by queueing everything that touches it. */
export function queuedDb(raw: Queries, enqueue = serial()): Db {
  return {
    run: (sql, params) => enqueue(() => raw.run(sql, params)),
    all: (sql, params) => enqueue(() => raw.all(sql, params)),
    transaction: (work) =>
      enqueue(async () => {
        await raw.run('BEGIN IMMEDIATE');
        try {
          const result = await work(raw);
          await raw.run('COMMIT');
          return result;
        } catch (error) {
          await raw.run('ROLLBACK').catch(() => {});
          throw error;
        }
      }),
  };
}

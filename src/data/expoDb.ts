import { openDatabaseAsync } from 'expo-sqlite';
import { queuedDb, type Db } from './db';

export async function openPhoneDb(name: string): Promise<Db> {
  const db = await openDatabaseAsync(name);
  await db.execAsync('PRAGMA journal_mode = WAL');
  await db.execAsync('PRAGMA busy_timeout = 5000');
  return queuedDb({
    run: async (sql, params = []) => { await db.runAsync(sql, params); },
    all: <T,>(sql: string, params: (string | number | null)[] = []) => db.getAllAsync<T>(sql, params),
  });
}

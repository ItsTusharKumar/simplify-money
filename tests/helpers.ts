import initSqlJs from 'sql.js';
import { createApi } from '../src/data/api';
import { queuedDb, serial, type Queries } from '../src/data/db';
import { Store } from '../src/data/store';

export class Killed extends Error {}

/** One database file. `connect` opens it like a fresh app launch, optionally dying after n statements. */
export async function databaseFile() {
  const SQL = await initSqlJs();
  const file = new SQL.Database();
  const lock = serial(); // SQLite lets one connection write at a time
  return {
    async connect(killAfter = Infinity) {
      let left = killAfter;
      const step = () => {
        if (left-- > 0) return;
        // What SQLite does with a half-finished transaction when a process dies.
        try { file.run('ROLLBACK'); } catch { /* none open */ }
        throw new Killed();
      };
      const raw: Queries = {
        async run(sql, params = []) { step(); file.run(sql, params); },
        async all<T>(sql: string, params: any[] = []) {
          step();
          const statement = file.prepare(sql);
          try {
            statement.bind(params);
            const rows: T[] = [];
            while (statement.step()) rows.push(statement.getAsObject() as T);
            return rows;
          } finally { statement.free(); }
        },
      };
      return Store.open(queuedDb(raw, lock));
    },
  };
}

type Item = Record<string, unknown>;
type Answer = { status: number; headers?: Record<string, string> } | 'offline' | undefined;

/** Pages and tokens like the real server: position cursors that repeat the boundary row. */
export class FakeServer {
  requests: string[] = [];
  intercept: (path: string, n: number) => Answer | Promise<Answer> = () => undefined;
  feed: Item[] = [];
  epoch = 1;
  constructor(public list: Item[], private pageSize = 3) {}

  api = () => createApi('', { fetch: this.fetch as typeof fetch, sleep: async () => {} });

  fetch = async (input: any): Promise<Response> => {
    const url = new URL(String(input), 'http://fake');
    this.requests.push(url.pathname + url.search);
    const answer = await this.intercept(url.pathname + url.search, this.requests.length);
    if (answer === 'offline') throw new TypeError('Network request failed');
    if (answer) return new Response('{}', answer);

    const at = Number(url.searchParams.get('cursor') ?? 0);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.pathname === '/v1/accounts') return json({ items: [] });
    if (url.pathname === '/v1/transactions') {
      const end = at + this.pageSize >= this.list.length;
      return json({
        items: this.list.slice(at, at + this.pageSize),
        next_cursor: end ? null : String(at + this.pageSize - 1),
        sync_token: `${this.epoch}:0`,
      });
    }
    const [epoch, since] = url.searchParams.get('since')!.split(':').map(Number);
    if (epoch !== this.epoch) return json({ error: 'sync_token_expired' }, 410);
    const news = this.feed.slice(since);
    const end = at + this.pageSize >= news.length;
    return json({
      items: news.slice(at, at + this.pageSize),
      next_cursor: end ? null : String(at + this.pageSize),
      sync_token: `${this.epoch}:${end ? this.feed.length : since}`,
    });
  };
}

export const row = (id: string, over: Item = {}): Item => ({
  id, account_id: 'acc_1', occurred_at: '2026-10-05T10:00:00Z', direction: 'debit',
  amount_minor: 1000, currency: 'INR', merchant: 'BLINKIT', category: 'GROCERIES',
  status: 'POSTED', updated_at: '2026-10-05T11:00:00Z', ...over,
});

export const legacy = (id: string, over: Item = {}): Item => ({
  id, account: '4821', txn_time: 1774981380, amount: '516.49', type: 'DR',
  merchant_name: 'BLINKIT', category: 'GROCERIES', status: 'POSTED', ...over,
});

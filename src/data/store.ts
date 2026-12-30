import type { Parsed, Txn } from '../core/normalize';
import { withBudget, type BudgetChange } from '../core/spending';
import type { Db, Queries } from './db';

export type Account = { id: string; bank: string; type: string; last4: string; nickname: string };

/** A full sync that has started and not finished. Saved with every page, so a kill can resume. */
export type FullSync = {
  /** Rows not seen since this run are gone from the server. Survives resuming. */
  startedRun: number;
  phase: 'list' | 'changes';
  cursor: string | null;
  /** Last id of the previous page. The server repeats it first on the next page. */
  boundaryId: string | null;
  /** Token from the first page: whatever changes while we are paging is after it. */
  since: string | null;
};

export type SyncState = {
  run: number;
  token: string | null;
  full: FullSync | null;
  lastSyncedAt: number | null;
};

const EMPTY: SyncState = { run: 0, token: null, full: null, lastSyncedAt: null };

/** Thrown when a newer sync has taken over and this one must stop writing. */
export class Superseded extends Error {}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS txn (
    id TEXT PRIMARY KEY NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    seen_run INTEGER NOT NULL,
    occurred_at INTEGER, month TEXT, direction TEXT, amount_minor INTEGER, currency TEXT,
    inr_minor INTEGER, merchant TEXT, category TEXT, status TEXT, account_ref TEXT,
    own_transfer INTEGER, raw TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS txn_newest ON txn (occurred_at DESC, id DESC) WHERE deleted = 0',
  `CREATE TABLE IF NOT EXISTS unreadable (
    id TEXT PRIMARY KEY NOT NULL, reason TEXT NOT NULL, raw TEXT NOT NULL, seen_run INTEGER NOT NULL)`,
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
];

const COLUMNS = `id, deleted, updated_at, seen_run, occurred_at, month, direction, amount_minor,
  currency, inr_minor, merchant, category, status, account_ref, own_transfer, raw`;

// The WHERE is "the latest truth wins": an older copy of a row, or of a row we
// know was deleted, changes nothing, whatever order the pages arrive in.
const UPSERT = `INSERT INTO txn (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET
    deleted=excluded.deleted, updated_at=excluded.updated_at, occurred_at=excluded.occurred_at,
    month=excluded.month, direction=excluded.direction, amount_minor=excluded.amount_minor,
    currency=excluded.currency, inr_minor=excluded.inr_minor, merchant=excluded.merchant,
    category=excluded.category, status=excluded.status, account_ref=excluded.account_ref,
    own_transfer=excluded.own_transfer, raw=excluded.raw
  WHERE excluded.updated_at >= txn.updated_at`;

export type Source = 'list' | 'changes';

export class Store {
  private constructor(private db: Db) {}

  static async open(db: Db): Promise<Store> {
    for (const statement of SCHEMA) await db.run(statement);
    return new Store(db);
  }

  async transactions(): Promise<Txn[]> {
    const rows = await this.db.all<any>(
      `SELECT id, occurred_at, month, direction, amount_minor, currency, inr_minor, merchant,
        category, status, account_ref, own_transfer
       FROM txn WHERE deleted = 0 ORDER BY occurred_at DESC, id DESC`);
    return rows.map((r) => ({
      id: r.id, occurredAt: r.occurred_at, month: r.month, direction: r.direction,
      amountMinor: r.amount_minor, currency: r.currency, inrMinor: r.inr_minor,
      merchant: r.merchant, category: r.category, status: r.status,
      accountRef: r.account_ref, isOwnTransfer: r.own_transfer === 1,
    }));
  }

  /** The record exactly as the server sent it. */
  async rawRecord(id: string): Promise<Record<string, unknown> | null> {
    const [row] = await this.db.all<{ raw: string }>('SELECT raw FROM txn WHERE id = ?', [id]);
    return row?.raw ? JSON.parse(row.raw) : null;
  }

  async unreadableCount(): Promise<number> {
    const [row] = await this.db.all<{ n: number }>('SELECT COUNT(*) AS n FROM unreadable');
    return row.n;
  }

  accounts = async (): Promise<Account[]> => (await readMeta<Account[]>(this.db, 'accounts')) ?? [];
  syncState = async (): Promise<SyncState> => (await readMeta<SyncState>(this.db, 'sync')) ?? EMPTY;
  saveAccounts = (accounts: Account[]) => writeMeta(this.db, 'accounts', accounts);

  budgets = async (): Promise<BudgetChange[]> => (await readMeta<BudgetChange[]>(this.db, 'budgets')) ?? [];

  /** Budgets are the user's own, so they sit apart from anything a sync can replace. */
  saveBudget(change: BudgetChange): Promise<BudgetChange[]> {
    return this.db.transaction(async (tx) => {
      const next = withBudget((await readMeta<BudgetChange[]>(tx, 'budgets')) ?? [], change);
      await writeMeta(tx, 'budgets', next);
      return next;
    });
  }

  /** Claims the store for a new sync. Any sync already writing is fenced off from here on. */
  begin(): Promise<SyncState> {
    return this.db.transaction(async (tx) => {
      const state = (await readMeta<SyncState>(tx, 'sync')) ?? EMPTY;
      const next = { ...state, run: state.run + 1 };
      await writeMeta(tx, 'sync', next);
      return next;
    });
  }

  /**
   * Saves a page together with the position that follows it, in one transaction.
   * Killed before: the page is fetched again. Killed after: we carry on from the next.
   */
  commit(run: number, source: Source, records: Parsed[], patch: Partial<SyncState>): Promise<SyncState> {
    return this.db.transaction(async (tx) => {
      const state = await this.fenced(tx, run);
      for (const record of records) await apply(tx, record, source, run);
      const next = { ...state, ...patch };
      await writeMeta(tx, 'sync', next);
      return next;
    });
  }

  /** Marks a full sync as finished and drops rows the server no longer has at all. */
  finishFull(run: number, token: string, now: number): Promise<void> {
    return this.db.transaction(async (tx) => {
      const state = await this.fenced(tx, run);
      await tx.run('DELETE FROM txn WHERE seen_run < ? AND deleted = 0', [state.full?.startedRun ?? run]);
      await tx.run('DELETE FROM unreadable WHERE seen_run < ?', [state.full?.startedRun ?? run]);
      await writeMeta(tx, 'sync', { ...state, token, full: null, lastSyncedAt: now });
    });
  }

  /** True when the server's record is one we have never seen, or newer than our copy. */
  async isNews(record: Parsed): Promise<boolean> {
    const [row] = await this.db.all<{ updated_at: number }>(
      'SELECT updated_at FROM txn WHERE id = ? UNION ALL SELECT 0 FROM unreadable WHERE id = ?',
      [record.id, record.id]);
    if (!row) return true;
    return record.kind === 'txn' && (record.updatedAt ?? 0) > row.updated_at;
  }

  private async fenced(tx: Queries, run: number): Promise<SyncState> {
    const state = (await readMeta<SyncState>(tx, 'sync')) ?? EMPTY;
    if (state.run !== run) throw new Superseded();
    return state;
  }
}

async function apply(tx: Queries, record: Parsed, source: Source, run: number) {
  // Seen, even if it turns out to be older than what we hold.
  await tx.run('UPDATE txn SET seen_run = ? WHERE id = ?', [run, record.id]);

  if (record.kind === 'unreadable') {
    // If we have a good earlier copy it stays on screen.
    await tx.run('INSERT OR REPLACE INTO unreadable (id, reason, raw, seen_run) VALUES (?,?,?,?)',
      [record.id, record.reason, record.raw, run]);
    return;
  }
  await tx.run('DELETE FROM unreadable WHERE id = ?', [record.id]);

  let updatedAt = record.updatedAt;
  if (updatedAt === null) {
    // The older records carry no updated_at. In the list that makes them the oldest
    // version there is; in the change feed, being sent at all means they are news.
    const [held] = source === 'changes'
      ? await tx.all<{ updated_at: number }>('SELECT updated_at FROM txn WHERE id = ?', [record.id])
      : [];
    updatedAt = held?.updated_at ?? 0;
  }

  if (record.kind === 'deleted') {
    // Kept as a tombstone so a late, older copy cannot bring it back.
    await tx.run(UPSERT, [record.id, 1, updatedAt, run,
      null, null, null, null, null, null, null, null, null, null, null, null]);
    return;
  }
  const t = record.txn;
  await tx.run(UPSERT, [t.id, 0, updatedAt, run, t.occurredAt, t.month, t.direction, t.amountMinor,
    t.currency, t.inrMinor, t.merchant, t.category, t.status, t.accountRef,
    t.isOwnTransfer ? 1 : 0, record.raw]);
}

async function readMeta<T>(db: Queries, key: string): Promise<T | null> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row ? JSON.parse(row.value) : null;
}

const writeMeta = (db: Queries, key: string, value: unknown) =>
  db.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);

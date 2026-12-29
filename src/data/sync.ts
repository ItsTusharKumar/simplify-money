import { parseRecord } from '../core/normalize';
import { HttpError, type Api } from './api';
import type { FullSync, Store } from './store';

export type SyncOptions = {
  /** Called after each page is safely stored, so the screen can show it. */
  onPage?: () => void;
  /** Also compare against the newest page of the list. Used when the user pulls to refresh. */
  verify?: boolean;
  now?: () => number;
};

const idOf = (item: any) => (item?.id == null ? null : String(item.id));
const isStatus = (error: unknown, status: number) =>
  error instanceof HttpError && error.status === status;

export function createSync(api: Api, store: Store) {
  let running: Promise<void> | null = null;

  /** Asking twice while a sync is running gives you that same sync. */
  return function sync(options: SyncOptions = {}): Promise<void> {
    running ??= syncOnce(api, store, options).finally(() => { running = null; });
    return running;
  };
}

/** Exported so tests can race two of these, as two app processes could. */
export async function syncOnce(api: Api, store: Store, options: SyncOptions = {}): Promise<void> {
  // Account names are nice to have. Failing to get them must not stop the transactions.
  const accounts = await api.accounts().catch(() => null);
  if (accounts?.length) await store.saveAccounts(accounts);

  const state = await store.begin();
  if (state.token && !state.full) {
    const upToDate = await incremental(api, store, state.run, state.token, options);
    if (upToDate) return;
  }
  await full(api, store, state.run, state.full, options);
}

/** False means the token is no good, or the server has moved on in a way the feed did not say. */
async function incremental(
  api: Api, store: Store, run: number, token: string, options: SyncOptions,
): Promise<boolean> {
  try {
    const next = await pullChanges(api, store, run, token, options);
    if (options.verify) {
      const { items } = await api.list(null);
      for (const item of items) if (await store.isNews(parseRecord(item))) return false;
    }
    await store.commit(run, 'changes', [], { token: next, lastSyncedAt: (options.now ?? Date.now)() });
    return true;
  } catch (error) {
    if (isStatus(error, 410)) return false;
    throw error;
  }
}

/** Applies the feed from `since` and returns the token to use next time. Safe to repeat. */
async function pullChanges(
  api: Api, store: Store, run: number, since: string, options: SyncOptions,
): Promise<string> {
  let cursor: string | null = null;
  for (;;) {
    const page = await api.changes(since, cursor);
    // The saved token does not move until the last page is in, so dying here just repeats.
    await store.commit(run, 'changes', page.items.map(parseRecord), {});
    options.onPage?.();
    if (page.next_cursor === null || page.next_cursor === cursor) return page.sync_token;
    cursor = page.next_cursor;
  }
}

const fresh = (run: number): FullSync =>
  ({ startedRun: run, phase: 'list', cursor: null, boundaryId: null, since: null });

async function full(
  api: Api, store: Store, run: number, saved: FullSync | null, options: SyncOptions,
): Promise<void> {
  let position = saved ?? fresh(run);
  let restartsLeft = 2;

  // Starting over takes a new run number, so that rows only the abandoned attempt
  // saw are swept at the end like any other row the server no longer has.
  const restart = async () => {
    restartsLeft--;
    run = (await store.begin()).run;
    position = fresh(run);
  };

  for (;;) {
    try {
      while (position.phase === 'list') {
        const page = await api.list(position.cursor);
        // Cursors are positions, not bookmarks. If the list moved while we were away, the
        // repeated row will not be the one we stopped at, and going on would skip rows.
        const moved = position.boundaryId !== null && idOf(page.items[0]) !== position.boundaryId;
        if (moved && restartsLeft > 0) { await restart(); continue; }

        position = {
          startedRun: position.startedRun,
          phase: page.next_cursor === null ? 'changes' : 'list',
          cursor: page.next_cursor,
          boundaryId: idOf(page.items[page.items.length - 1]),
          since: position.since ?? page.sync_token,
        };
        await store.commit(run, 'list', page.items.map(parseRecord), { full: position });
        options.onPage?.();
      }
      const token = await pullChanges(api, store, run, position.since!, options);
      await store.finishFull(run, token, (options.now ?? Date.now)());
      options.onPage?.();
      return;
    } catch (error) {
      // 400: the saved cursor means nothing to this server. 410: too much time has passed.
      const stale = isStatus(error, 410) || (isStatus(error, 400) && position.cursor !== null);
      if (!stale || restartsLeft === 0) throw error;
      await restart();
    }
  }
}

import { describe, expect, it } from 'vitest';
import { HttpError, NetworkError } from '../src/data/api';
import { Superseded, type Store } from '../src/data/store';
import { createSync, syncOnce } from '../src/data/sync';
import { databaseFile, FakeServer, Killed, legacy, row } from './helpers';

const ids = async (store: Store) => (await store.transactions()).map((t) => t.id).sort();
const amountOf = async (store: Store, id: string) =>
  (await store.transactions()).find((t) => t.id === id)?.amountMinor;

/** Eight rows, then a feed with an edit, a delete, a late arrival and two stale copies. */
function busyServer() {
  const server = new FakeServer([
    row('a'), row('b', { status: 'PENDING' }), row('c', { status: 'PENDING' }),
    row('twin1'), row('twin2'), legacy('10'), legacy('11'), legacy('12'),
  ]);
  server.feed = [
    row('b', { amount_minor: 1500, updated_at: '2026-10-06T00:00:00Z' }),
    { id: 'c', deleted: true, updated_at: '2026-10-06T00:00:00Z' },
    row('late', { occurred_at: '2026-08-30T00:00:00Z', updated_at: '2026-10-06T00:00:00Z' }),
    row('11', { amount_minor: 51649, category: 'DINING_OUT', updated_at: '2026-10-06T00:00:00Z' }),
    row('b', { amount_minor: 999, status: 'PENDING', updated_at: '2026-10-05T12:00:00Z' }),
    row('c', { status: 'PENDING', updated_at: '2026-10-05T12:00:00Z' }),
  ];
  return server;
}
const SETTLED = ['10', '11', '12', 'a', 'b', 'late', 'twin1', 'twin2'];

async function expectSettled(store: Store) {
  expect(await ids(store)).toEqual(SETTLED);
  expect(await amountOf(store, 'b')).toBe(1500);
  expect((await store.transactions()).find((t) => t.id === '11')?.category).toBe('DINING_OUT');
  expect((await store.syncState()).full).toBeNull();
}

describe('a complete sync', () => {
  it('keeps every row once, keeps identical twins, and lets the latest version win', async () => {
    const store = await (await databaseFile()).connect();
    await syncOnce(busyServer().api(), store);
    await expectSettled(store);
  });

  it('gives the same answer when repeated', async () => {
    const store = await (await databaseFile()).connect();
    const server = busyServer();
    for (let i = 0; i < 3; i++) await syncOnce(server.api(), store, { verify: true });
    await expectSettled(store);
    expect(server.requests.filter((r) => r === '/v1/transactions?limit=100')).toHaveLength(3);
  });
});

describe('being killed', () => {
  it('recovers from death at every single database statement', async () => {
    let kills = 0;
    for (let n = 0; ; n++) {
      const file = await databaseFile();
      const server = busyServer();
      try {
        await syncOnce(server.api(), await file.connect(n));
        expect(kills).toBeGreaterThan(50);
        return;
      } catch (error) {
        if (!(error instanceof Killed)) throw error;
        kills++;
      }
      const relaunched = await file.connect();
      await syncOnce(server.api(), relaunched);
      await expectSettled(relaunched);
    }
  });

  it('carries on from the page it reached', async () => {
    const file = await databaseFile();
    const server = busyServer();
    server.intercept = (path) => (path.includes('cursor=4') ? 'offline' : undefined);
    await expect(syncOnce(server.api(), await file.connect())).rejects.toThrow(NetworkError);
    server.intercept = () => undefined;
    server.requests = [];
    const store = await file.connect();
    await syncOnce(server.api(), store);
    expect(server.requests.filter((r) => r.startsWith('/v1/transactions?'))[0]).toContain('cursor=4');
    await expectSettled(store);
  });

  it('starts over if the list moved underneath the saved position', async () => {
    const file = await databaseFile();
    const server = busyServer();
    server.intercept = (path) => (path.includes('cursor=4') ? 'offline' : undefined);
    await syncOnce(server.api(), await file.connect()).catch(() => {});
    server.intercept = () => undefined;
    server.list.splice(0, 2); // everything shifts up; resuming blindly would skip two rows
    server.feed = [];
    const store = await file.connect();
    await syncOnce(server.api(), store);
    expect(await ids(store)).toEqual(['10', '11', '12', 'c', 'twin1', 'twin2']);
  });
});

describe('a token the server no longer accepts', () => {
  it('syncs again from scratch without ever emptying the screen', async () => {
    const store = await (await databaseFile()).connect();
    const server = busyServer();
    await syncOnce(server.api(), store);

    server.epoch = 2;
    server.list = server.list.filter((r) => !['a', 'c'].includes(r.id as string));
    server.list.push(row('late'));
    server.feed = [];
    const counts: number[] = [];
    server.intercept = async () => { counts.push((await store.transactions()).length); return undefined; };
    await syncOnce(server.api(), store);

    expect(Math.min(...counts)).toBe(8);
    expect(await ids(store)).toEqual(SETTLED.filter((id) => id !== 'a'));
    // The list now carries the old copy of b. Ours is newer and stays.
    expect(await amountOf(store, 'b')).toBe(1500);
  });
});

describe('two syncs at once', () => {
  it('shares one sync inside the app', async () => {
    const store = await (await databaseFile()).connect();
    const server = busyServer();
    const sync = createSync(server.api(), store);
    await Promise.all([sync(), sync(), sync()]);
    expect(server.requests.filter((r) => r === '/v1/transactions?limit=100')).toHaveLength(1);
    await expectSettled(store);
  });

  it('lets only the newest write when two processes race', async () => {
    const file = await databaseFile();
    const server = busyServer();
    const results = await Promise.allSettled([
      syncOnce(server.api(), await file.connect()), syncOnce(server.api(), await file.connect()),
    ]);
    const failures = results.filter((r) => r.status === 'rejected');
    expect(failures).toHaveLength(1);
    expect(failures[0].reason).toBeInstanceOf(Superseded);
    await expectSettled(await file.connect());
  });
});

describe('failures', () => {
  it('never cost the user what they could see', async () => {
    const store = await (await databaseFile()).connect();
    const server = busyServer();
    await syncOnce(server.api(), store);
    for (const answer of ['offline', { status: 500 }, { status: 429, headers: { 'Retry-After': '900' } }] as const) {
      server.intercept = () => answer;
      await expect(syncOnce(server.api(), store, { verify: true })).rejects.toThrow();
      await expectSettled(store);
    }
  });

  it('retries through a bad patch, but not a request that is simply wrong', async () => {
    const store = await (await databaseFile()).connect();
    const server = busyServer();
    server.intercept = (_, n) => (n % 3 === 0 ? { status: n % 2 ? 500 : 429 } : undefined);
    await syncOnce(server.api(), store);
    await expectSettled(store);

    server.intercept = () => ({ status: 404 });
    server.requests = [];
    await expect(syncOnce(server.api(), store)).rejects.toThrow(HttpError);
    expect(server.requests).toHaveLength(2); // accounts, then changes: once each
  });

  it('counts records it could not read, and keeps the good copy it had', async () => {
    const store = await (await databaseFile()).connect();
    const server = new FakeServer([row('a'), row('b', { amount_minor: 'lots' })]);
    await syncOnce(server.api(), store);
    expect(await ids(store)).toEqual(['a']);
    expect(await store.unreadableCount()).toBe(1);

    server.feed = [row('a', { amount_minor: null, updated_at: '2026-10-09T00:00:00Z' }), row('b')];
    await syncOnce(server.api(), store);
    expect(await ids(store)).toEqual(['a', 'b']);
    expect(await amountOf(store, 'a')).toBe(1000);
    expect(await store.unreadableCount()).toBe(1);
  });
});

describe('pull to refresh', () => {
  it('notices when the list has rows the change feed never mentioned', async () => {
    const store = await (await databaseFile()).connect();
    const server = new FakeServer([row('a'), row('b')]);
    await syncOnce(server.api(), store);
    server.list = [row('x'), row('y')];
    await syncOnce(server.api(), store, { verify: true });
    expect(await ids(store)).toEqual(['x', 'y']);
  });
});

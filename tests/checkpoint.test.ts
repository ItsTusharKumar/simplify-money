// The whole engine against the real mock server, bad behaviour included, checked
// against the published totals. Point FIXTURES at other data to check that instead.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mockDir, startMock } from '../scripts/mock.mjs';
import { decimalToMinor } from '../src/core/money';
import { groupByMonth } from '../src/core/months';
import { spendingByCategory } from '../src/core/spending';
import { createApi } from '../src/data/api';
import { syncOnce } from '../src/data/sync';
import { databaseFile } from './helpers';

const PORT = 4300 + (process.pid % 600);
const url = `http://127.0.0.1:${PORT}`;
let server: any;

beforeAll(async () => {
  server = startMock({ PORT: String(PORT) }, 'ignore');
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${url}/v1/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('mock server did not start');
}, 60_000);
afterAll(() => server?.kill());

it('matches the checkpoint to the paisa, through the 500, 429, 503 and slow pages', async () => {
  const fixtures = process.env.FIXTURES ?? path.join(mockDir(), 'fixtures');
  const checkpoint = JSON.parse(readFileSync(path.join(fixtures, 'checkpoint.json'), 'utf8'));
  const store = await (await databaseFile()).connect();
  await syncOnce(createApi(url), store);
  await syncOnce(createApi(url), store, { verify: true });

  const rows = await store.transactions();
  expect(rows).toHaveLength(checkpoint.transaction_count);
  expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  expect(await store.unreadableCount()).toBe(0);

  const ours = Object.fromEntries(groupByMonth(rows)
    .map((g) => [g.month, { spend: g.totals.spend, income: g.totals.income }]));
  const theirs = Object.fromEntries(Object.entries<any>(checkpoint.months)
    .map(([m, t]) => [m, { spend: decimalToMinor(t.spend), income: decimalToMinor(t.income) }]));
  expect(ours).toEqual(theirs);

  // The category screen has to agree with the month it belongs to.
  const byCategory = Object.fromEntries(Object.keys(theirs).map((m) =>
    [m, spendingByCategory(rows, { from: m, to: m }).reduce((sum, c) => sum + c.spend, 0)]));
  expect(byCategory).toEqual(Object.fromEntries(Object.entries(theirs).map(([m, t]) => [m, t.spend])));
}, 120_000);

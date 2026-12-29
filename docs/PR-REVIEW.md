# Review of PR #412: "Track: load transactions from the new API"

**Verdict: request changes.** Comments 1 to 7 block the merge. Numbers come from running the PR's
own functions over the mock server's data.

### 1. One failed request empties the screen for good. **Block**
`useTransactions.ts:30-37`, `TrackScreen.tsx:31`

`res.ok` is never checked. A 500 returns `{"error": ...}`, so `...body.items` throws, and the `catch`
clears every transaction the user could already see. `error` is never reset, and the error screen has no
list to pull, so there is no way back without restarting the app. This is not rare: the mock server
answers the sixth list request with a 500, so this PR never gets past page 5.

Keep what is on screen, show the error beside it, retry 5xx and 429 (respecting `Retry-After`), and clear
the error on the next success.

### 2. It crashes on anything before 1 April 2026. **Block**
`useTransactions.ts:57`

2,281 of the 4,675 records use an older shape: `txn_time`, `amount: "516.49"`, `type: "DR"`,
`merchant_name`. `t.occurred_at.slice` throws a TypeError on the first one, around page 49. The `Txn` type
says this cannot happen, but nothing checks the response against it. Convert both shapes to one type where
the response is read.

### 3. The spending total is wrong. **Block**
`useTransactions.ts:63-67`

It adds every debit. September 2026 shows ₹2,87,168.55 and should be ₹2,39,609.82. Two causes:
- Transfers between the user's own accounts and card bill payments are counted as spending.
- Dollar amounts are added as if they were rupees. A $20.00 subscription adds ₹20.00 instead of about
  ₹1,735. `fx.inr_minor` has the right value.

### 4. Some transactions appear twice. **Block**
`useTransactions.ts:32`, `TrackScreen.tsx:36`

Each page starts by repeating the last row of the page before. Three pages of 50 hold 148 transactions,
not 150. Appending shows the repeats and counts them twice. Using the index as the key hides the warning
React would have given. Merge by `id` and use it as the key. Do not merge by content: the data has two pairs
of real purchases that match in everything except `id`.

### 5. Transactions land in the wrong month. **Block**
`useTransactions.ts:57`

`slice(0, 7)` takes the UTC month. Anything between midnight and 5:30 am on the 1st in India goes into the
month before. The salary paid at 12:45 am on 1 October is shown as September income.

### 6. Overlapping loads corrupt the list. **Block**
`useTransactions.ts:26-49`

`onEndReached` can fire again before the first load returns. Both calls hold the same `cursor` and the same
old `transactions`, so a page is fetched twice and whichever finishes last overwrites the other. Pulling to
refresh while a page is loading has the same problem. Allow one load at a time and use a functional update.

### 7. Changes and deletions are never picked up. **Block**
`useTransactions.ts:30`

`sync_token` is ignored and `/changes` is never called. That feed settles pending payments at different
amounts, removes seven transactions and adds late ones, so the list stays wrong until a full reload. Nothing
is saved on the phone either, so opening the app offline shows an error. I would accept the offline part as
an agreed follow-up, but not the stale amounts.

### 8. A month's total is shown before the month has loaded. **Let through, with a follow-up**
`TrackScreen.tsx:40-41`

"Spent" grows as the user scrolls, with nothing to say it is partial. Label it until the month is complete.

### 9. Amounts are not written the Indian way. **Let through if fixed in this PR**
`TrackScreen.tsx:8, 41`, `useTransactions.ts:66`

`en-US` gives ₹1,234,567.89, where our users read ₹12,34,567.89. The header has no commas at all. Summing
`amount_minor / 100` also drifts (`287168.5499999999`). Add up whole paise and format at the end.

### 10. The whole list is rebuilt on every render. **Let through**
`TrackScreen.tsx:24-29`

Grouping and flattening run each time, and `Row` is not memoised. Fine for 50 rows, worth fixing before the
full history is loaded. Also move the hard-coded `10.0.2.2` address into config: it only works on an
emulator.

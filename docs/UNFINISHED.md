# What's unfinished

- **Scrolling is not measured on a phone.** The list is virtualised and rows are memoised, but there are no
  frame timings from a mid-range Android yet.
- **TalkBack is not tested.** Rows, headers and buttons have spoken labels. Nobody has used the app with
  only a screen reader.
- **Sync runs only while the app is open.** It resumes after a kill, but there is no background job.
- **The first sync takes about 45 seconds** against the mock server, because pages must be fetched in
  order and some are slow. The newest month shows after the first page, and month totals show a loading
  placeholder until the end, so nobody reads a half-finished number.
- **A connection that comes back is noticed by retrying** every 3 to 12 seconds, not by listening to the
  phone's network state.
- **Budgets live only on this phone,** because the API has nowhere to save them. There is no alert when one is
  close to running out. "Next month" means the month after the newest transaction, not after today's date.
- **No automated tests of the screens.** Tests cover parsing, totals, storage and sync. The screens were
  checked by hand.

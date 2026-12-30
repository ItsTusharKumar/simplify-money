# AI disclosure

## What I used

**Claude Code (Claude Opus)** for almost everything: the app code, the tests, checking the data, and first drafts of the README,
the data notes, the PR review, the decision log and this page.

## What I did

- Decided how the app should behave: amounts that are clearly not final while loading, refunds shown separately, spending by category, the filter and budgets.
- Ran it on my own phone (Samsung Galaxy M34 5G). The September and October totals on it match the checkpoint.
- Used Simplify Money myself, collected feedback from three friends, and tried to link my bank for the teardown.
- **What I have not done:** read all the code. I looked over the filter, but did not check it fully.

## Where the AI's version was worse than mine

**Its version.** I had asked for a loading skeleton, because half-loaded totals looked final. Claude replaced every amount with a grey
block until the whole history was in:

```tsx
{state === 'ready' ? <Text style={[styles.totalValue, { color }]}>{value}</Text>
  : state === 'loading' ? <View style={[styles.skeleton, { backgroundColor: theme.line }]} />
    : <Text style={[styles.waiting, { color: theme.muted }]}>Not ready</Text>}
```

It never showed a wrong number, but on a first install that means about 45 seconds of totals showing nothing.

**Mine.** What I wrote (spelling fixed):

> "for 45 sec a black skeleton showing nothing is not good on first install, we can show the amount as well as a loading or fetching
> skeleton which will be shown till the list is fetched"

```tsx
<Text style={[styles.small, { color: theme.muted }]}>{ready ? label : `${label} so far`}</Text>
<Text style={[styles.totalValue, { color: ready ? color : theme.muted }]}>{value}</Text>
```

The amount is there from the start, grey and labelled "so far", with a loading sign under it. The idea is mine, and Claude typed the code.
Compare `src/ui/Rows.tsx` in commits `1f6860b` and `23240d3`.

## Other things it got wrong

- Search lost focus after one letter in the browser, because of a keyboard setting it chose.
- "Can't reach the server" stayed on screen while data was already downloading again.
- An error saving to the phone was reported as being offline.

All three are fixed.

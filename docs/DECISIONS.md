# Decision log

I built this with Claude Code. Entries 1 to 5 started from something I asked for or disagreed with. Entries 6 to 10
are technical choices Claude proposed and I kept. Quotes are my own messages from while we were building, with spelling fixed.

## 1. Show amounts while loading, but make it obvious they are not final

This took three tries.

1. The first version showed normal-looking totals with a small "So far, more to load". I thought it "can confuse user" and asked for a
   loading skeleton.
2. Claude then hid the amounts behind grey blocks until everything was in. When I thought about a first install, 45 seconds of a
   skeleton "showing nothing is not good".
3. Now the amounts show from the start, but grey, labelled "so far", with a loading sign under them. They turn into normal numbers only
   when the full history is in. If the connection drops, they say "Not complete yet".

The difference is real: with only the first pages loaded, October shows ₹92,288.75 spent. The final number is ₹1,09,784.98.

**Rejected:** versions 1 and 2.
**How sure:** sure about showing something. The Spending screen still waits for the full history, because half the spending would look
safely under budget when it is not.

## 2. Refunds stay in Earned, but I don't agree with it

**Rejected:** taking refunds out of Earned.

"Refunds are our own money which is returned." That is not earning. But the checkpoint counts them as income, so taking
them out would make my months disagree with it. We kept the checkpoint's rule and added a line under Earned saying how much of
it is refunds. October has ₹2,333.00.

**How sure:** I would not call refunds earned. But with only two boxes, Spent and Earned, Earned is where I would show them.

## 3. Moving money between my own accounts is neither spent nor earned

**Rejected:** counting every debit as spending.

I think of it as one savings account and one account for daily expenses. Moving money between them is "not a spend". The app
only treats it this way when the record says the other side is my own account. Rent or money sent to a person still
counts as spending.

**How sure:** very. The totals only match the checkpoint this way.

## 4. Spending by category, over one month or several

**Rejected:** putting charts or category totals on the main screen. "Showing a bunch of data at homepage can slower the page",
so it has its own screen.

**Why it matters to a user:** I don't check this daily, but once a month it helps. At the end of the month I want to see where the money
actually went and what I spent the most on. I would keep this in a finance app.

The categories have to add up to exactly the same Spent total as the month. A test checks that for all 13 months.

## 5. A budget stays until I change it

**Rejected:** entering every budget again each month.

I asked to "set budget for next month". Claude proposed two rules: a budget carries on until it is changed, and past months
cannot be edited, so an old result does not change later. Budgets are saved only on the phone, because the API has nowhere to keep them.

If I spend more than the budget, it just shows that I overspent. It does not block or warn.

**How sure:** fine with both. If I want a different budget, I can change it from the next month.

## 6. SQLite, not AsyncStorage

A page of transactions and the position after it are saved together, in one database transaction. If the app is killed, either
both are there or neither is, so it carries on from the right place. With two separate saves, a kill in between could skip a page.

**How sure:** very. A test kills the app at every database statement and checks that the next launch recovers.

## 7. Work out my own totals and ignore `/v1/summary/months`

That endpoint gives October income as ₹27,333. The checkpoint says ₹2,45,135. A ready-made total that is wrong is worse than
none, so the app adds up the transactions itself.

**How sure:** very. All 13 months match the checkpoint.

## 8. Two transactions are the same only if the `id` is the same

**Rejected:** matching on merchant, amount and time.

The data has two pairs of real purchases that are identical except for `id`. Matching on content would delete a real payment.

**How sure:** very for this data. If a bank ever sends the same payment under two ids, the app would show it twice.

## 9. The newest `updated_at` wins, not the last to arrive

The change feed ends with two old copies of transactions. If the last one to arrive won, they would undo newer data. Deleted rows
are remembered too, so an old copy cannot bring them back.

**How sure:** sure, as long as the server's timestamps can be trusted.

## 10. Pending payments count, with a label

**Rejected:** leaving them out until they settle.

Simplify Money's own summary counts them, so the app does too. But they can change: of 25 pending payments, 7 settled at a
different amount and 5 disappeared. So the month says how many pending payments it includes.

**How sure:** yes. If a payment shows as pending, I see it as money already debited, so it belongs in Spent.

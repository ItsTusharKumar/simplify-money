# What the data made me decide

| What is in the data | What the app does |
|---|---|
| **Two record shapes.** 2,281 of 4,675 records, everything before 1 April 2026, use `account`, `txn_time` in seconds, `amount` as text and `type: DR/CR`. The API README mentions only the newer shape. | Both become one type as they are read. Text amounts are converted digit by digit, never through a float. |
| **Every page starts with the last row of the page before.** | One database row per `id`. The repeat is also useful: if it is not the row we stopped at, the list has moved, and we start again instead of skipping rows. |
| **Two pairs of purchases match in everything except `id`.** | Both are kept. The checkpoint count of 4,686 is only right if they are. |
| **Months are Indian months.** The salary arrives at 12:45 am on the 1st, which is still the previous month in UTC. | Dates are worked out at UTC+5:30 whatever the phone is set to. |
| **`/v1/summary/months` disagrees with the checkpoint.** I could reproduce it exactly: UTC months, own transfers counted both ways, and nothing from the change feed. It gives October 2026 an income of ₹27,333 instead of ₹2,45,135. | Not used. Totals come from the rows on the phone, so they always match the list below them. |
| **Own transfers are marked two ways:** `counterparty.type: OWN_ACCOUNT` in new records, `linked_account` in old ones. `TRANSFERS_OUT` is different: it is money sent to other people. | Marked rows are shown but not counted. The category alone is never enough to leave a row out. |
| **Refunds are credits.** The checkpoint counts them as income. | Counted as income, to match. A refund is not really earned, so each month also says how much of Earned is refunds. |
| **Dollar payments** carry `fx.inr_minor`. | The rupee value is shown and counted, with the dollar amount beside it. With no rupee value, the row is shown and the month says "1 not counted". |
| **25 pending payments.** The change feed settles 20, seven of them at a different amount, and removes the other 5. | Counted, because the backend's own summary counts them, and the month says how many are pending. |
| **The feed repeats itself.** Its last two records are old copies, one of them putting a settled payment back to pending at a lower amount. | The newest `updated_at` wins, not the last to arrive. |
| **Three late transactions** go into August and September 2026. One is dated 31 August in UTC but belongs to September in India. | Months are recalculated from all rows, so closed months can change. |
| **Old-shape records are edited using the new shape,** with the same `id`. | The `id` alone decides what is the same transaction. |
| **Categories can be missing or new** (`BNPL_EMI`, `INSURANCE_PREMIUM`, `DINING_OUT`). | Any code is turned into readable words. None is "Uncategorised". |

## With more time

- Join a refund to the purchase it came from.
- Ask the backend team to fix the summary endpoint, or remove it.

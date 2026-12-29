# How it is built

## The rule that matters most

A stock quantity can only change together with a new entry in the stock ledger, in the same transaction, and the numbers must match. `firestore.rules` checks this on Google's servers, so it holds even against an administrator with a modified browser.

| Rule from the specification | Where it is enforced |
| --- | --- |
| Unique codes and batch numbers | Codes are document ids. Creating over an existing one is refused |
| Stock changes only through approved transactions | `posted()` in the rules, `Act.post()` in the app |
| No production without materials, unless overridden | `startProduction`, plus the `production.override` permission in the rules |
| Rejected batches never enter stock | Only an approved check posts a `PRODUCTION` entry |
| Dispatch cannot exceed stock | Lots cannot go below zero, and other customers' reservations are protected |
| Every adjustment has a reason and a person | Required in the journal rule |
| History is preserved | No rule allows deleting anything. Ledger, audit, payments and formula versions cannot be edited |
| Formula changes do not alter past batches | Each batch stores its own copy of the formula lines and the version number |
| Every write leaves an audit entry | `stamped()` in the rules requires one in the same transaction |

## Layers

- `src/core/flows` holds the business rules. It knows nothing about screens or Firebase.
- `src/core/engine.ts` runs one action as one transaction with one audit entry.
- `src/core/db.ts` is the storage contract. `db-firestore.ts` is live. `db-memory.ts` runs the demo and the tests, so both use the same workflows.
- `src/ui` holds the screens.

## Data

| Collection | Holds |
| --- | --- |
| `materials`, `products` | Current balances, with a map of lots in each document |
| `journals` | The stock ledger |
| `purchases`, `intakes` | Orders, and deliveries with tests and samples |
| `formulas`, `formulas/{id}/versions` | Current formula and its history |
| `production` | Batches, usage, cost and quality result |
| `orders`, `payments`, `dispatches`, `attachments` | Sales, receipts, deliveries and photos |
| `adjustments` | Counts and corrections, with approval |
| `customers`, `suppliers`, `settings`, `counters` | Reference data |
| `users`, `invites`, `audit` | People, access and the activity log |

## Known limits

- Saving needs a connection. Looking things up works offline from data already on the device. This is deliberate: two phones offline could promise the same stock.
- Hiding costs from a role hides them on screen. The cost fields sit in the same records as the quantities, so a technical person with stock access could still read them. Formulas are different: the server refuses them completely.
- The rules prove that each balance matches its ledger entry. They cannot add up lots or order lines. "Check the books" in Settings does that.
- Invoices are not fiscal documents and are not connected to URA's EFRIS.

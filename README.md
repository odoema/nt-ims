# NT-IMS

**Nile Tropical Inventory Management System.** One shared record of purchasing, material testing, formulas, production, quality, stock, sales and dispatch for Nile Tropical Industries Ltd.

Authored by [brianodoch.com](https://brianodoch.com)

[Open the system](https://nile-tropical-ims.web.app) · [Look around the demo](https://nile-tropical-ims.web.app/?demo) · [User guide](docs/GUIDE.md) · [Set-up and deployment](docs/DEPLOY.md) · [How it is built](docs/ARCHITECTURE.md)

## How the work flows

```mermaid
flowchart LR
  S[Contact supplier] --> R[Goods arrive] --> T{Quality test} -- passed --> M[Raw materials]
  T -. sample .-> K[Samples kept]
  T -. rejected .-> X[Losses report]
  M --> P[Production] --> Q{Quality check} -- approved --> F[Finished stock]
  Q -. sample .-> K
  Q -. rejected .-> X
  O[Customer order] -- reserves --> F --> D[Dispatch] --> C[Delivered, with proof]
```

## What it does

| Area | Highlights |
| --- | --- |
| Purchasing | Orders, approval, arrivals, incoming tests, retained samples, supplier payments |
| Formulas | Scales to any batch size, converts units, costs each piece, keeps every version |
| Production | Planned, running, quality check, completed, rejected or cancelled. Compares expected with actual usage |
| Stock | By lot and expiry date, soonest expiry first, valued at actual cost |
| Sales | Orders that reserve stock, discounts by permission, payments, invoices and receipts |
| Dispatch | Separate preparation and authorization, transport receipt photos, WhatsApp message, signature, returns, digital dispatch book |
| Control | Permanent stock ledger, activity log, six roles with adjustable permissions, a check that reconciles every balance |
| Reports | 20 reports with filters, Excel, PDF and Google Drive |

## Built with

React and TypeScript on Firebase Hosting, Cloud Firestore, Firebase Authentication and Google Drive. It runs on the free Firebase plan and installs on Android from the browser menu.

## Work on the code

```bash
npm ci
npm run dev          # then open http://localhost:5173/?demo
npm test             # workflow tests
npm run test:rules   # security rules on the Firestore emulator, needs Java 25
```

Do not commit formulas, prices agreed with customers, or customer details. They belong only in the database.

© 2026 Brian Odoch, [brianodoch.com](https://brianodoch.com). All rights reserved.

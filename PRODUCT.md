# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person (the owner) tracking their own household money on their phone. The most frequent job is logging a purchase right after it happens: a grocery run, a fare, a bill payment, a personal item or a piggery purchase. Checking what's left and reviewing the month are secondary.

## Product Purpose

HomeOps is a household expenses tracker for groceries, bills, transport, personal spending, wallets and a small piggery. It exists so the owner can capture every peso quickly and see where the month's money went, without an account or an online service. Success: logging a purchase takes seconds, and the month's total, budget left and wallet balances are always correct.

## Positioning

Private by design: no login and no online database; records stay on the owner's phone and PC. It is built around the owner's real household (pesos, several bank accounts, e-wallets and cash, a piggery alongside the home) rather than generic budget categories.

## Operating Context

- Used mostly on a phone, added to the home screen and launched full-screen; also usable on a computer browser.
- Capture happens on the go, often one-handed, right after buying something.
- The desktop app keeps the shared records on the PC; the iPhone app keeps its own copy, works offline and syncs with the PC on home Wi-Fi. A plain browser keeps records in IndexedDB. JSON backups move data anywhere else.
- The ledger is in Philippine pesos (₱). A wallet can hold US dollars (a foreign salary in Wise), converted at the rate the owner types.

## Capabilities and Constraints

- Trackers: Groceries, Bills, Credit, Transport, Personal, Piggery (optional). Each record has an optional **Paid from** wallet.
- Wallets: optional; a linked record lowers the balance, overspending is blocked with an error, deleting refunds, transfers between wallets with balance-checked undo and an optional fee (counted as spending, taken out of the amount by default).
- Wise: one wallet per currency, shown as one card with the total in pesos. Only USD and PHP. Each record keeps the rate it was saved with; changing the rate changes totals, not history.
- Ledger: exactly one ledger line per money record, linked by record ID; delete from a tracker or the Ledger with a confirm dialog and an Undo toast; deleting a bill asks whether to keep its past payments.
- Monthly budget ceiling with "safe to spend a day"; Money in; global search; period switcher per screen.
- Backup & data: download/restore a `.json` backup; one-time import from the old Supabase version via `tools/cloud-export.html`.
- Stack: plain HTML + vanilla JS (`index.html`, `assets/js/*`), Tailwind CSS 3 compiled from `src/app.css`, all fonts/icons bundled locally so it works offline. Must stay wrappable with Capacitor for a future Android APK.
- Respects the phone's reduce-motion setting.

## Brand Commitments

- The product name **HomeOps** stays.
- Look: **Silver and Green**, chosen by the owner on 2026-12-26 and replacing the earlier forest/mint style. Silver canvas, near-black Home header and sidebar, one strong green, large plain numbers, evilcharts charts.
- Icons are HomeOps' own set (`assets/js/icons.js`), drawn from the logo's roof and ledger bars. Don't mix in another icon library.
- Wallets are not GCash-specific: the owner uses several banks and e-wallets plus cash, so copy and examples must not single out one provider.

## Evidence on Hand

- Real app with real flows; no testimonials, users beyond the owner, or metrics. Do not invent any.

## Product Principles

1. Capture first: the path from opening the app to a saved record is the shortest path in the product.
2. Money must be correct: wallet balances, ledger links and undo are never compromised for looks.
3. Private by design: nothing implies accounts or cloud; sync stays on the home network.
4. Built for one real household, not a generic finance app.

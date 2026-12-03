# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person (the owner) tracking their own household money on their phone. The most frequent job is logging a purchase right after it happens: a grocery run, a fare, a bill payment, a personal item or a piggery purchase. Checking what's left and reviewing the month are secondary.

## Product Purpose

HomeOps is a household expenses tracker for groceries, bills, transport, personal spending, wallets and a small piggery. It exists so the owner can capture every peso quickly and see where the month's money went, without an account or an online service. Success: logging a purchase takes seconds, and the month's total, budget left and wallet balances are always correct.

## Positioning

Fully on-device: no login, no online database, nothing leaves the phone. It is built around the owner's real household (pesos, several bank accounts, e-wallets and cash, a piggery alongside the home) rather than generic budget categories.

## Operating Context

- Used mostly on a phone, added to the home screen and launched full-screen; also usable on a computer browser.
- Capture happens on the go, often one-handed, right after buying something.
- Data lives per browser address in IndexedDB; moving data between devices is done with a JSON backup (Backup & data → Download / Restore), shared through the phone's share sheet.
- Currency is Philippine peso (₱).

## Capabilities and Constraints

- Trackers: Groceries, Bills, Transport, Personal, Piggery. Each record has an optional **Paid from** wallet.
- Wallets: optional; a linked record lowers the balance, overspending is blocked with an error, deleting refunds, transfers between wallets with balance-checked undo.
- Ledger: exactly one ledger line per money record, linked by record ID; delete from a tracker or the Ledger with a confirm dialog and an Undo toast; deleting a bill asks whether to keep its past payments.
- Monthly budget ceiling with "safe to spend a day"; Money in; global search; period switcher per screen.
- Backup & data: download/restore a `.json` backup; one-time import from the old Supabase version via `tools/cloud-export.html`.
- Stack: plain HTML + vanilla JS (`index.html`, `assets/js/*`), Tailwind CSS 3 compiled from `src/app.css`, all fonts/icons bundled locally so it works offline. Must stay wrappable with Capacitor for a future Android APK.
- Respects the phone's reduce-motion setting.

## Brand Commitments

- The product name **HomeOps** stays.
- Standing preference (chosen 2026-12-03 over bolder directions): keep the current look, a conventional, familiar budgeting-app style (forest/mint green, white cards, rounded category icons, bottom nav with a central add button), refined rather than replaced.
- Wallets are not GCash-specific: the owner uses several banks and e-wallets plus cash, so copy and examples must not single out one provider.

## Evidence on Hand

- Real app with real flows; no testimonials, users beyond the owner, or metrics. Do not invent any.

## Product Principles

1. Capture first: the path from opening the app to a saved record is the shortest path in the product.
2. Money must be correct: wallet balances, ledger links and undo are never compromised for looks.
3. Private by design: nothing implies accounts, sync or cloud.
4. Built for one real household, not a generic finance app.

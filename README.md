# HomeOps

Household expenses tracker: groceries, bills, transport, personal spending, wallets and the piggery.
Version 2 runs entirely on the device. There is no login and no online database; nothing leaves your phone.

## Run it locally

You need Node.js (any recent version).

```bash
npm install        # once, installs the Tailwind CSS compiler
npm run dev        # serves the app and rebuilds CSS while you edit
```

The terminal prints two addresses:

- **On this computer** – `http://localhost:5173`
- **On your phone** – `http://192.168.x.x:5173` (phone and computer on the same Wi-Fi)

Open the phone address in Chrome, then use the browser menu → **Add to Home screen** to launch it full-screen like an app.

> Data is stored per address. Records you add at `localhost` on the computer are separate from
> the ones you add on your phone. Use **Backup & data** to move them between devices.

If Windows asks whether to allow Node through the firewall, allow it on private networks so the phone can connect.

## Wallets are optional

- Every record (grocery run, bill, trip, personal item, piggery purchase) has a **Paid from** field.
  Leave it on **No wallet** and the record is simply logged.
- Pick a wallet and its balance goes down by that amount. If the wallet doesn't have enough,
  the app shows an error and nothing is saved, so you can pick another wallet or top it up first.
- Deleting a linked record puts the money back in that wallet.
- **Wallets → Transfer** moves money between two wallets (e.g. a GCash cash-out). Undoing a transfer
  is also checked against the balance.
- Renaming a wallet carries the new name over to every record linked to it.

## Deleting and the ledger

- Every money record (trip, personal item, piggery purchase, grocery run, bill payment, money in)
  has exactly one ledger line, linked by the record's ID, never by matching text or amounts.
- Deleting a record removes its ledger line and returns linked money to its wallet. Two identical
  records on the same day stay separate.
- You can delete from the tracker tab or from the Ledger. The confirm dialog lists what will be removed,
  and a toast offers **Undo** for a few seconds.
- Deleting a bill asks whether to keep its past payments in the ledger.
- Older data saved with text tags like `[ref:transport:12]` is upgraded automatically when the app opens.

## Where the data lives

- Stored in the browser's IndexedDB on the device (`assets/js/local-db.js`).
- The app asks the browser to keep the data persistent so it isn't cleared to free up space.
- **Backup & data** (gear icon) → *Download backup* saves a `.json` file of everything; on a phone it opens the share sheet so you can send it to Drive, email or Messenger.
- *Restore from backup* replaces what's on the device with a backup file.

### Bringing over data from the old online version

1. Open `tools/cloud-export.html` (needs internet) and sign in with your old account.
2. It downloads `homeops-cloud-export-YYYY-MM-DD.json`.
3. In the app: **Backup & data → Restore from backup** and pick that file.

## Project layout

```
index.html                 markup for every screen and modal
assets/js/local-db.js      on-device database (IndexedDB) with a Supabase-style query API
assets/js/core.js          state, helpers, navigation, data loading, wallet checks
assets/js/views.js         every screen: home, lists, boards, filters, detail sheets
assets/js/records.js       ledger links, wallet movements, delete with undo, data upgrade
assets/js/forms.js         every add/edit form (one sheet, a different layout per tracker)
assets/js/search-boot.js   global search, startup
assets/js/ui.js            mobile shell: bottom sheets, search, backup/restore
src/app.css                stylesheet source (compiled to assets/css/app.css)
tailwind.config.js         brand colours and fonts
assets/img/                logo and app icons
assets/fonts, assets/vendor  bundled fonts and icons so the app works offline
tools/cloud-export.html    one-time export from the old Supabase version
legacy/                    the previous online version and retired v2 scripts, for reference
```

After adding or changing Tailwind classes in `index.html` or the JS files, run `npm run build:css`
(or keep `npm run dev` running) so `assets/css/app.css` includes them.

## Brand

| Token | Hex | Use |
| --- | --- | --- |
| Forest 800 | `#144C36` | headline cards, active states |
| Forest 700 | `#165F41` | primary buttons |
| Mint 300 / 400 | `#6BE5AE` / `#3DD68C` | lively accent: logo roof, highlights, today markers |
| Sun 400 | `#FFC93C` | warnings, piggery |
| Canvas | `#F1F6F2` | app background |
| Ink | `#0F241B` | text |

Type: Bricolage Grotesque for headings and amounts, Plus Jakarta Sans for everything else.
Motion is kept subtle (screen fade-in, list rows rising in, press feedback, count-up on the home total)
and is switched off when the phone's "reduce motion" setting is on.

## Next step: a real installable app

The app is plain HTML/JS with every dependency bundled, so it can be wrapped with
[Capacitor](https://capacitorjs.com/) to produce an Android APK without changing the code.
IndexedDB keeps working inside the Capacitor web view. Two things to swap at that point:
backup download/share should use the Capacitor Filesystem and Share plugins.

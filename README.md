# HomeOps

Household expenses tracker: groceries, bills, transport, personal spending, wallets and the piggery.
Version 2 has no login and no online database; nothing goes to the internet.
With the desktop app, your records live on your PC and your phone uses the same ones over home Wi-Fi.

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

## Desktop app (one click to start, one to stop)

Two icons on the Desktop, like the AIO Dashboard:

- **HomeOps** starts the server in the background and opens HomeOps in its own window
  (no tabs or address bar). Clicking it again brings the open window to the front.
- **Stop HomeOps** closes the window, stops the server and removes the tray icon.
- Your phone can use the same records over Wi-Fi: see **Use it on your phone (sync)** below.

While it runs, a HomeOps icon sits in the tray (near the clock): left-click opens the window,
right-click shows the server status, the logs folder and *Stop HomeOps and quit*.
Closing the window leaves the server running in the tray; use **Stop HomeOps** to end everything.

Build it (or rebuild after pulling changes to `desktop-app/`), from the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-desktop-app.ps1
```

(`npm run desktop` does the same.)

It uses only what's already in Windows (the .NET Framework C# compiler) and Node.js, and creates:
`desktop-app\HomeOps.exe`, `desktop-app\app.ico` / `stop.ico`, and the two Desktop shortcuts.

- The server listens on port 5180: `http://127.0.0.1:5180` on this PC, and the PC's Wi-Fi address for phones.
  A phone has to pair with a code first (below). Only the app's own files are served, never the rest of the project.
- Records: `%LOCALAPPDATA%\HomeOps\data\homeops-data.json` (the same format as a backup file).
  The first change each day keeps a copy of the day before in `data\backups` (the newest 14).
- Records from the dev server (port 5173) or a normal browser aren't in it. Move them in with
  **Backup & data → Download backup** there, then **Restore from backup** in the desktop window.
- Logs: `%LOCALAPPDATA%\HomeOps\logs` (`app.log`, `server.log`).
- Don't move or rename the project folder without rebuilding: the shortcuts and the app point to it.

## Use it on your phone (sync)

The desktop app keeps one copy of the records on the PC. The PC window and every connected phone
read and save that same copy, so they always match: a save on the phone shows up on the PC within
a few seconds, and the other way round.

1. Start HomeOps on the PC (Desktop icon) and open **Backup & data**.
   The card **Use HomeOps on your phone** shows an address like `http://192.168.1.85:5180` and a 6-digit code.
2. On the phone, on the same Wi-Fi, open that address in **Safari** (iPhone) or **Chrome** (Android).
3. Type the code. It works once and for 10 minutes; 5 wrong tries cancel it. Each phone pairs once.
4. Add it to the Home Screen (Safari: **Share → Add to Home Screen**) so it opens like an app.

Good to know:
- The phone works while it's on the same Wi-Fi and HomeOps is running on the PC. Otherwise it shows
  "Can't reach your PC" and reconnects by itself. Saves never pretend to work: if the PC can't be
  reached, the form says nothing was saved.
- Keep the PC's address the same (set a fixed IP for it in the router), or the phone's Home Screen icon
  will point to the old address. If it changes, open the new address and pair again.
- **Backup & data → Disconnect all** (on the PC) signs every phone out; they need a new code.
- Records that were on the phone before stay saved in the phone's browser, but aren't used while it's
  connected to the PC. To bring them over: Download backup there first, then Restore from backup.
- Traffic stays on your home network and isn't encrypted (plain `http`), so only pair on Wi-Fi you trust.
- If the phone can't open the address, allow Node.js through Windows Firewall on **private** networks
  and make sure Windows treats your Wi-Fi as a private network.
- `npm run dev` doesn't sync: it serves the app to the phone, but each browser keeps its own records.

**The iPhone app (`ios/`) syncs differently:** it keeps its own copy and works offline anywhere, then
catches up with the PC whenever both are on the same Wi-Fi. In the app: **Backup & data → Sync with
your PC**, type the address (e.g. `192.168.1.85:5180`) and the code. Changes made on both sides while
apart are combined; wallet balances add up. Details in `ios/README.md`.

## Works offline (PWA)

`sw.js` saves the app's own files the first time it opens, so HomeOps still opens when the
server isn't running. It always asks the server first, so updated files show up right away.
Browsers allow this only on `localhost`, `127.0.0.1` or `https`: the desktop app and the computer get it,
a phone over the Wi-Fi address (`http://192.168.x.x`) does not (the app still works there, it just needs the server).
With the desktop app, the window still opens when the server is stopped, but it asks you to start HomeOps,
because the records are kept by the server.
In Edge or Chrome on the computer you can also use **Install HomeOps** from the address bar.

## Wallets are optional

- Every record (grocery run, bill, trip, personal item, piggery purchase) has a **Paid from** field.
  Leave it on **No wallet** and the record is simply logged.
- Pick a wallet and its balance goes down by that amount. If the wallet doesn't have enough,
  the app shows an error and nothing is saved, so you can pick another wallet or top it up first.
- Deleting a linked record puts the money back in that wallet.
- **Wallets → Move money** moves money between two wallets, with an optional fee. The fee is taken out of the
  amount (or added on top, your choice) and counts as spending under "Transfer fees". Undoing a transfer
  returns the fee too, and is checked against the balance.
- Renaming a wallet carries the new name over to every record linked to it.

## Wise and US dollars

- **Wallets → Wallet → Wise** makes one card with a dollar balance and a peso balance, totalled in pesos.
- A wallet named Wise that was saved as a plain wallet shows **Add dollars and today's rate**. It becomes the pesos
  side ("Wise pesos") and keeps its records.
- You type the rate ($1 = ₱…) and can change it anytime. Totals follow the new rate; past records keep the rate
  they were saved with.
- **Money in** can be in dollars (a foreign salary). The ledger shows it in pesos.
- **Convert** turns dollars into pesos, with the fee and, if you type it, the exact amount received.
- Only USD and PHP are supported. Update every device before adding dollars: older versions of the app read
  $1,200 as ₱1,200.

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

- Desktop app and connected phones: on the PC, in `%LOCALAPPDATA%\HomeOps\data` (see above).
- Otherwise (`npm run dev`, or any other server): in the browser's IndexedDB on the device (`assets/js/local-db.js`).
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
assets/js/local-db.js      on-device database (IndexedDB) with a Supabase-style query API; sends queries to the PC hub when there is one
assets/js/icons.js         the HomeOps icon set
assets/js/charts.js        draws the Home charts (loads assets/vendor/evil-charts.js when needed)
assets/js/core.js          state, helpers, navigation, data loading, wallet checks
assets/js/views.js         every screen: home, lists, boards, filters, detail sheets
assets/js/records.js       ledger links, wallet movements, delete with undo, data upgrade
assets/js/forms.js         every add/edit form (one sheet, a different layout per tracker)
assets/js/search-boot.js   global search, startup
assets/js/ui.js            mobile shell: bottom sheets, search, backup/restore, offline registration
sw.js                      service worker: opens the app without the server (PWA)
manifest.webmanifest       app name, icons and colours for installing
desktop-app/               HomeOps.cs (tray app), MakeIcons.cs, app.ico, stop.ico
scripts/serve.js           small server (PORT, HOST and DATA_DIR can be set; DATA_DIR turns on the hub)
scripts/hub.js             PC hub: the shared records, phone pairing, daily copies, iPhone app sync (/api/sync)
scripts/build-desktop-app.ps1  builds HomeOps.exe, the icons and the Desktop shortcuts
ios/                       the iPhone app (Xcode project that wraps the web app); see ios/README.md
.github/workflows/ios-ipa.yml  builds the iPhone app into an unsigned .ipa on GitHub Actions
src/app.css                stylesheet source (compiled to assets/css/app.css)
tailwind.config.js         brand colours and fonts
assets/img/                logo and app icons
assets/fonts, assets/vendor  bundled fonts and charts so the app works offline (licences in assets/vendor/LICENSES.txt)
icons/                     every icon as an SVG file, and preview.html (made by npm run icons)
tools/cloud-export.html    one-time export from the old Supabase version
legacy/                    the previous online version and retired v2 scripts, for reference
```

After adding or changing Tailwind classes in `index.html` or the JS files, run `npm run build:css`
(or keep `npm run dev` running) so `assets/css/app.css` includes them.

## Brand

| Token | Hex | Use |
| --- | --- | --- |
| Primary | `#13734A` | buttons, selected states, groceries |
| Spark | `#4BE0A0` | money left on Home, chart line, logo roof |
| Hero | `#111816` | Home header, sidebar, Wise card |
| Canvas | `#D9DDDB` | app background |
| Box / Well | `#F8FAF9` / `#EDF1EF` | cards / areas inside a card |
| Ink | `#121A17` | text |
| Bad / Warn | `#B02A30` / `#855700` | overdue and delete / due soon |

The colours are variables at the top of the "SILVER AND GREEN" part of `src/app.css`.

Type: Bricolage Grotesque for headings and amounts, Plus Jakarta Sans for everything else.
Motion is kept subtle (screen fade-in, list rows rising in, press feedback, count-up on the home total)
and is switched off when the phone's "reduce motion" setting is on.

## Next step: a real installable app

The app is plain HTML/JS with every dependency bundled, so it can be wrapped with
[Capacitor](https://capacitorjs.com/) to produce an Android APK without changing the code.
IndexedDB keeps working inside the Capacitor web view. Two things to swap at that point:
backup download/share should use the Capacitor Filesystem and Share plugins.

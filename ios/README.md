# HomeOps for iPhone (sideloaded IPA)

A small native iOS app that runs the same HomeOps web app as the browser and the desktop app,
full screen, with no server and no internet needed (except the optional AI receipt scan).
GitHub Actions builds it into an unsigned `.ipa` that you install with a sideloading tool.

Nothing here changes the browser or desktop versions: `npm run dev`, `localhost:5173` and the
desktop app work exactly as before.

## What's in this folder

```
ios/
  HomeOps.xcodeproj/          the Xcode project (target "HomeOps", iOS 15+, iPhone and iPad)
  HomeOps/
    AppDelegate.swift, SceneDelegate.swift
    WebAppViewController.swift  full-screen web view; outside links open in Safari
    LocalSchemeHandler.swift    serves the bundled app at homeops://app.local/
    NativeBridge.swift          saves records as files in the app; backups via the share sheet
    Info.plist, LaunchScreen.storyboard, Assets.xcassets (icon drawn from the HomeOps logo)
    www/                        filled at build time by sync_web.sh (git-ignored)
  sync_web.sh                 copies index.html, manifest and assets/ from the project into www/
  build_ipa.sh                builds the IPA on a Mac (unsigned, or signed with a Team ID)
  ExportOptions.plist         used for signed builds only
  tools/make_icons.py         redraws the app icon from the logo (Pillow); output is committed
```

The workflow is `.github/workflows/ios-ipa.yml` at the top of the repository (GitHub only runs
workflows from there).

## Build the IPA (no Mac needed)

1. Push the project to GitHub. The workflow runs by itself when anything in `ios/`, `index.html`,
   `manifest.webmanifest` or `assets/` changes, on any branch.
   Once the workflow file is on the default branch (`main`) you can also start it by hand:
   **Actions → Build iOS app (unsigned IPA) → Run workflow**.
2. Open the finished run and download **HomeOps-iOS-unsigned-ipa** under *Artifacts*.
   It's a zip: unzip it to get `HomeOps-2.0.0-unsigned.ipa`.

A build takes about 5 minutes. Mac runners count 10× against GitHub's free minutes on private
repositories (public repositories are free).

## Install it on the iPhone

Use a sideloading tool, which signs the app with your Apple ID:

- **Sideloadly** (Windows/Mac): connect the iPhone by cable, drag the `.ipa` in, enter your Apple ID, Start.
- **AltStore / SideStore**: open the `.ipa` from Files on the phone.

Then on the iPhone: **Settings → General → VPN & Device Management** → trust your Apple ID,
and (iOS 16+) turn on **Settings → Privacy & Security → Developer Mode**.

With a free Apple ID the app must be re-signed every 7 days (AltStore/SideStore can do it
automatically). Re-signing or installing a newer build keeps your records, as long as the
bundle ID stays `com.homeops.tracker` (Sideloadly: leave "change bundle ID" off).
Deleting the app deletes its records, so download a backup first.

## How the iPhone app keeps your records

- Records are saved as files in the app's own storage (`Application Support/HomeOps/tables`),
  not in web storage, which iOS can clear. They're included in the phone's iCloud or computer backups.
- **Backup & data → Download backup** opens the iOS share sheet: *Save to Files*, AirDrop, Messenger…
  **Restore from backup** picks a `.json` file from Files.
- **Sync with your PC** (optional, Backup & data): type the address and 6-digit code shown in HomeOps
  on the PC. The app keeps working offline anywhere; it sends what you logged to the PC and fetches
  the PC's changes whenever both are on the same Wi-Fi (on opening, every 15 seconds while open, and
  a moment after each save). If both already have records, you choose which side's records to keep.
  - Changes made on both sides while apart are combined: new and deleted records are copied over,
    edits are merged field by field (newest wins), and wallet balances add up (a ₱200 payment on the
    phone and a ₱1,000 one on the PC both come off the wallet).
  - Records made on the phone get long unique ids so they never clash with the PC's.
  - Restoring a backup or erasing data while syncing does it on the PC too (the PC must be reachable).
  - The first connection asks for **Local Network** access: tap Allow. The connection is plain `http`
    on your home Wi-Fi, so only sync on Wi-Fi you trust.
  - Without syncing, it's a separate copy on the phone: move records with a backup file.
- The AI receipt scan needs internet and your Gemini key, entered once in the app. The photo goes
  straight from the phone to Google, as in the browser version.

## Build on a Mac instead

```bash
cd ios
./build_ipa.sh unsigned                  # same as the workflow
TEAM_ID=ABCDE12345 ./build_ipa.sh ad-hoc # signed, with an Apple Developer account
```

Or open `HomeOps.xcodeproj` in Xcode, pick your team under *Signing & Capabilities* and press Run.
The "Copy the web app into www" build step runs `sync_web.sh` first, so the app always has the
current web files. Debug the page with Safari → Develop → (your iPhone) → HomeOps.

## Changing things

- Web app changes need nothing here: the next build picks them up. Run `npm run build:css`
  first if you changed Tailwind classes (as for the browser version).
- App version: `MARKETING_VERSION` (and `CURRENT_PROJECT_VERSION`) in `HomeOps.xcodeproj/project.pbxproj`.
- Icon: change `assets/img/logo.svg`'s design in `tools/make_icons.py`, run `python ios/tools/make_icons.py`.

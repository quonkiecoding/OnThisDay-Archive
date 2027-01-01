# End log: fix run, 25 December 2026

Branch `overnight`. Nothing was pushed or deployed.

## Result
- `npm test`: 50 of 50 pass (43 before).
- `npm run test:browser`: 46 of 46 pass (40 before), in Chromium.
- `npm run shots`: no sideways scrolling or small touch targets reported.

## Fixed and ticked
| Task | What changed |
|---|---|
| **32** | An old tab can no longer overwrite a newer list. Every save carries a version; an old one gets 409, then the page re-reads, merges and retries. It also re-reads when you return to the tab. |
| **33** | README "Local data" now says activity syncs. Test added for both empty-page messages. |
| **35** | The notice says all playlists share 10,000. A 51st playlist is refused with a reason, before any quota is spent. |
| **D1** | 101 literal colors moved into variables. Expanding them back gives a file byte-identical to the old one. |
| **67** | README, its screenshot and `CLAUDE.md` updated; nine unused classes removed. |

## Choices made
- **The video list moved into the Durable Object.** KV cannot compare and write in one step and can serve an old copy. KV still gets a mirror, so older code still finds a list.
- Merging: additions and removals from both devices are kept. For the video list, the later sync wins. Removing a playlist on one device wins over re-syncing it on another.
- Signing out still wins: a tab from before cannot bring deleted data back.
- Five older tests saved without a version. They now send one; no assertion was removed.
- The new color variables are named by value (`--k-181818`), not by purpose. Renaming them is optional later work.
- Tasks 32 and 35 are in one commit because they share files.

## Still open (not fixable here)
- **51:** your decision. Bring Shorts back, or delete the Shorts code.
- **63:** WebKit is not installed and this environment has no network. Run `npx playwright install webkit && npm run test:webkit`.
- **39–44:** need real devices. Use `/testlab.html`.

## Before you deploy
1. Export from **Settings → Export and import**.
2. The new storage has not run on real Cloudflare or `wrangler dev` (wrangler is not installed here). Try `npm run dev` first.
3. The first read copies the list from KV into the Durable Object. No new migration entry is needed.
4. Reload tabs that were open before the deploy; their saves are refused as out of date.
5. If you roll back after deploying, the older code reads the KV mirror.

## Check by hand after deploying
- Add a playlist on the phone, then return to an open tab on the PC: it should appear.
- Sync now, then check that the video count is unchanged.

## Also noticed
- The README intro GIF was not redone and may show the old layout.
- An earlier note flags that the Shorts touch layer over the YouTube player may break YouTube's embed rules. Check this before bringing Shorts back.

## Later the same day: new logo and settings page
- **Logo:** app icons (512, 192, maskable), login page, settings header and browser tab now use the new monochrome logo. Header and tab show only the triangle face, because the lettering is unreadable that small.
- **New public file:** `/icon.svg` (the tab icon) is served without the password, like the other icons.
- **Settings:** every section starts open and can still be closed. Two columns on wide screens, a ruler as setup progress, ticks on finished steps.
- Tests: 50 unit, 47 browser, all passing.
- Not changed: `docs/onthisday-intro.gif`. Its title card already shows this design, in a red frame; its app mock-ups still show the old red play badge.
- A home screen icon that is already installed may stay old until you remove and add it again.

## 26 December 2026: date order and day-month search
- **Settings → Dates and search:** European (default) or American order, saved per device. Two-digit years mean 20YY.
- **Search:** a day and month without a year (`24-12`) finds that day in every year. The date box still needs a year.
- **Home on phones:** new Large / 4 grid choice, saved on the device.
- **PC player:** the video now follows its frame and stays 16:9 in short, wide windows.
- **Cloudflare:** the Worker name in `wrangler.jsonc` is now `onthisday-archive`, matching Cloudflare.
- **Notes:** `TASKS.md` now says where data is stored.
- **Tests:** 52 unit and 50 browser (Chromium). Not committed, pushed or deployed.

# onthisday-archived
Notes last updated: 26 December 2026.
Cloudflare Worker version of yt-chrono-archive's "On This Day" page.
- `src/worker.js`: password gate, OAuth, YouTube reads. `public/`: the page. `test/`: `npm test`.
- `public/sync.js`: YouTube sync. The video list (`library`) and history, likes, Watch later and positions (`activity`, merged by `merge.js`) live in the Durable Object (`src/activity-store.js`); no tokens go in them. KV keeps the Google keys, channel details and a mirror of `library`.
- Every `library` save sends the `rev` it was based on; an older one gets 409. `public/library.js` re-reads, merges and retries. Write the list only through it.
- Keep `Referrer-Policy: strict-origin-when-cross-origin`, or YouTube's player fails with error 153.
- Thumbnails are saved in a second Durable Object (`src/thumbs.js`) and served from `/thumb/<id>`; `public/thumbs.js` fills in the missing ones in the background. Show video pictures with `thumbImg(v)` (`public/cards.js`).
- Read-only: only the `youtube.readonly` scope. Never add a write call.
- Dates come from titles only (`public/dates.js`, mirrors `extract_title_date` and `on_this_day`). Never guess.
- Never log or commit secrets or tokens. Every route except the icon, CSS and fonts needs the password.
- `public/app.js` holds state and loading; routing is in `routes.js`, added playlists in `playlists.js`; views are in `watch.js`, `shorts.js`, `lists.js`, `archive.js`, `cards.js`, `pages.js` (You, calendar, playlists). `suggest.js` is search suggestions.
- At most 50 playlists; 10,000 videos for the channel and 10,000 shared by all playlists. Shorts are turned off in `public/videos.js`.
- `npm run test:browser` runs `e2e/` in Chromium with demo data (first time: `npx playwright install chromium`).
- Real-device results: `/testlab.html` (linked from Settings) saves a JSON report. Reports go in `reports/` (ignored); read them with `npm run report`. Add new hand checks to `public/testlab-items.js`.
- Typed dates follow the order in Settings (`dateOrder()` in `public/dates.js`, European by default). Never hard-code DD-MM in UI text.

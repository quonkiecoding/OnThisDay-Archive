<p align="center">
  <img src="docs/onthisday-intro.gif" alt="OnThisDay Archive: upload with Chrono Archive, deploy from GitHub to Cloudflare, then browse your YouTube archive by date" width="800">
</p>

<h1 align="center">OnThisDay Archive</h1>

<p align="center">
  Your YouTube archive, one day at a time.<br>
  A private, password-locked, read-only website that runs on Cloudflare Workers.
</p>

<p align="center">
  <a href="#setup">Setup</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-dates-work">Dates</a> ·
  <a href="#security-and-privacy">Security</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#development">Development</a>
</p>

![OnThisDay view showing videos from 24 December in earlier years](docs/screenshot.png)

<p align="center"><sub>Demo data with placeholder thumbnails.</sub></p>

This is the "On This Day" page of [yt-chrono-archive](https://github.com/quonkiecoding/yt-chrono-archive) as a website. It reads your YouTube uploads and playlists and shows what you recorded on today's date in earlier years.

## Features

- **OnThisDay:** today's month and day across earlier years. Videos from 29 February also appear on 28 February in non-leap years.
- **Browse:** all videos, by month, by playlist, short, long, or undated.
- **Search:** the whole archive, words in any order, month names or dates, such as `Christmas December 2023`.
- **Links and Back:** each view and search has its own address, and Back returns to where you were.
- **Layouts:** grid, 4 grid (2×2 on mobile) or list, sorted by date or length.
- **Built-in player:** one watch page with Previous, Next, autoplay, resume, playlist queue and miniplayer. A video that cannot play offers YouTube and is skipped by autoplay. Ctrl/Cmd-click opens YouTube.
- **Home on phones:** choose Large or 4 grid (2×2); saved on the device.
- **Home and You:** a YouTube-style home and watch page made only from your own videos, with history, Watch later and liked videos.
- **Calendar:** a month view and a year heatmap with today marked.
- **Search extras:** filter by year; a one-letter typo shows close matches when nothing matches exactly.
- **Shuffle:** a playlist or today's videos.
- **Total video time:** optional counter in the left menu (turn on in Settings), updated at each video sync.
- **Sync across devices:** the video list, playlists, history, likes, Watch later and positions.
- **Phones:** touch layout, offline screen, and device tests under **Settings → Device tests**.

YouTube Shorts are turned off: every upload is shown as a regular video.

## How dates work

Dates come from **video titles only**, never from upload dates, and are never guessed.

| Title contains | Example |
| --- | --- |
| `YYYY MM DD` or `YYYY-MM-DD` | `2024-12-24 Christmas Eve` |
| `YYYYMMDD` | `20241224 Christmas Eve` |
| Date and time (screen recordings) | `2024-12-24-18-30-00`, `20241224183000` |

A video is listed under **No date** if its title has no date, an impossible date, or several different dates.

In the date picker and search box you can type `DD-MM-YYYY`, `MM-DD-YYYY` or `YYYY-MM-DD`. A day and month alone, such as `24-12`, finds that day in every year. A two-digit year means 20YY. **Settings → Dates and search** picks European (default) or American order, saved per device; it decides dates that could be read both ways.

## Setup

Setup happens in the browser, with nothing to install.

**You need:**

- A [GitHub](https://github.com) account
- A [Cloudflare](https://dash.cloudflare.com/sign-up) account
- A Google account that owns your YouTube channel

### 1. Get the code into GitHub

Fork this repository, or create your own repository named `onthisday-archived` and push these files to it.

### 2. Deploy to Cloudflare

1. In the Cloudflare dashboard, open **Workers & Pages** and select **Create application**.
2. Next to **Import a repository**, select **Get started**, then choose your repository.
3. Keep the name `onthisday-archive` (it must match `name` in `wrangler.jsonc`) and the deploy command `npx wrangler deploy`.
4. Select **Save and Deploy**, then note your `*.workers.dev` address.

The storage (Cloudflare KV and a Durable Object) is created automatically on the first deploy.

### 3. Set your password

In your Worker, go to **Settings → Variables and Secrets** and add:

| Type | Name | Value |
| --- | --- | --- |
| Secret | `APP_PASSWORD` | A long, unique password |

The site stays locked until this is set.

### 4. Create your Google credentials

Open `https://YOUR-ADDRESS/settings` and enter your password. Keep this page open, as it shows the redirect URI you need.

1. [Create a Google Cloud project](https://console.cloud.google.com/projectcreate). An existing yt-chrono-archive project also works.
2. [Enable **YouTube Data API v3**](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
3. In [**Google Auth Platform**](https://console.cloud.google.com/auth/overview), complete the app details, choose **External**, and add your own Google account as a test user.
4. Under [**Clients**](https://console.cloud.google.com/auth/clients), create a client of type **Web application**.
5. Add this as an **Authorised redirect URI**: `https://YOUR-ADDRESS/auth/callback`
6. Download the client's JSON file.

> [!IMPORTANT]
> While the Google app is in **Testing**, your YouTube sign-in expires every 7 days. To avoid this, select **Publish app** under **Audience**, then sign in again. Google may show an "unverified app" warning for your own app.

### 5. Connect YouTube

Back on `/settings`:

1. Drop the downloaded JSON file into **Save your keys**, then select **Save keys**. The keys go here, not into Cloudflare.
2. Select **Sign in with Google** and choose the account that owns your channel.

Your videos now sync. A change to the keys can take a minute to apply.

## Using the app

### Syncing and quota

Pages open from the saved copy, and YouTube is only contacted when that copy is old.

| Saved copy | What happens | Approximate quota |
| --- | --- | --- |
| Under 10 minutes old | Nothing | None |
| Older | Quick sync for new uploads | Usually 2 units |
| Over a day since the last full sync, or **Sync now** | Full sync, including renames and deletions | 1 unit per 50 videos |
| First load | Everything is read | 2 units per 50 videos |

YouTube's default quota is free and allows 10,000 units a day.

### Playlists

Select **Playlists** in the sidebar. Add one by pasting a link or ID, or with **Pick from your channel**; open one to play, shuffle, sync or remove it.

You can have up to 50 playlists. The saved copy holds up to 10,000 videos from your channel, and 10,000 shared by all playlists.

### Short and long videos

- **Short videos:** up to 3 minutes by default (1, 3, 5 or 10).
- **Long format:** 20 minutes or more by default (10, 20, 30 or 60).

Both can show today's date or all videos. They go by length only.

### Several devices

A tab re-reads the video list when you come back to it. If two devices save at once, the changes are merged.

### Export and import

**Settings → Export and import** saves playlists and activity to a file without passwords or tokens. Importing adds to what is there.

### Signing out

| Action | Effect |
| --- | --- |
| **Lock** | Returns to the password screen |
| **Settings → Sign out all devices** | Every device needs the password again; YouTube stays connected |
| **Sign out of YouTube** | Disconnects YouTube. The saved video list, thumbnails, playlists and activity stay |

## Security and privacy

- **Read-only:** the app asks only for the `youtube.readonly` scope and cannot change your channel.
- **Password:** every page and API route requires it. Only the icon and stylesheet are public. Login attempts are rate limited.
- **Secrets:** Google keys are stored encrypted in Cloudflare KV. The sign-in token stays in an encrypted, HTTP-only cookie on each device.
- **Saved data:** titles, video IDs, thumbnail images and links, lengths and playlist details are stored in your own Cloudflare account (a Durable Object, with a copy in KV).
- **Synced activity:** watch history, playback positions, likes and Watch later are saved in your own Cloudflare account and shared between your devices. Each browser keeps a local copy, so changes made offline are sent later.
- **Local data:** a copy of the video list is kept in the open tab so reloads are instant; **Lock** clears it. Descriptions and view counts are read when you open a video and are not saved.
- **Third parties:** your browser loads fonts from Google, and thumbnails not saved yet, the player and its script (`youtube.com/iframe_api`) from YouTube.

> [!WARNING]
> The saved list can include titles of private and unlisted videos. Anyone with your password can see it, so choose a strong one and do not share it.

To remove the app's access completely, also revoke it in your [Google account connections](https://myaccount.google.com/connections).

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Locked. Add the APP_PASSWORD secret" | Complete [step 3](#3-set-your-password) and reload. |
| `redirect_uri_mismatch` from Google | The redirect URI must exactly match the one shown on `/settings`. |
| Google blocks access | Add your account as a test user, or publish the app. |
| Signed out every week | Publish the Google app, then sign in again. |
| Keys stopped working after a password change | Save them again on `/settings`. |
| "Too many tries" | Wait a minute. |
| A video is under **No date** | Put a single valid date in its title, then select **Sync now**. |

## Development

Requires Node.js 22 or later.

```bash
npm install
echo 'APP_PASSWORD="choose-a-local-password"' > .dev.vars
npm run dev
```

The app runs at `http://localhost:8787`. To sign in locally, add `http://localhost:8787/auth/callback` as a redirect URI in Google.

```bash
npm test          # run the tests
npm run test:browser   # browser tests with demo data (first: npx playwright install chromium)
npm run shots     # screenshots of every screen into shots/
npm run report    # read device test reports from reports/
npm run deploy    # deploy from your machine (run `npx wrangler login` first)
```

### Project layout

```text
src/worker.js          Password gate, Google sign-in, YouTube reads
src/activity-store.js  Durable Object: video list and activity
public/                The web app
  dates.js             Reading dates from titles
  sync.js              Syncing with YouTube
  library.js           Saving the video list and merging devices
test/, e2e/            Unit and browser tests
wrangler.jsonc   Cloudflare configuration
```

## Limitations

Date overrides (`overrides.csv`) from the desktop app are not included. The year heatmap in Calendar is not the desktop app’s Coverage view.

## License

[MIT](LICENSE)

# Spotimix handoff (read this first)

Owner: moviewatcher1946-hue. Two repos work together:
- **Player** (this repo, `spotify-react-web-client`): the Spotify-look UI, deployed to Render as `spotimix-player`.
- **Synx** (`Synx`, branch `nimbus-host`): the server that holds the music in Google Drive and serves it to the player.

The site the user opens is `https://spotimix.ddns.net`. It is the player. Synx is `https://synx.ddns.net`. Spotimix is the only app the user sees; Synx only supplies data. Do not ask the user to test Synx separately.

## How the user works (read this)
- Be direct. No long explanations, no excuses, no apologies chains. Make the change, push it, say what changed in one or two lines.
- Push straight to `main` (player) and `nimbus-host` (Synx). Do not create branches or pull requests unless asked.
- The user cannot see code. They give you screenshots, console errors, or Render screenshots. Read them carefully.
- Never invent a cause. Verify in code, then say what you checked.
- The user limited investigation to a few stages at a time. Respect that.

## Render (verified)
- Workspaces: `Movie's workspace` (tea-da7gn62fngtc73fe2kcg), `Render Hosting` (tea-dcdtn16k1f9s739sqa20), `SPOTIFY` (tea-dckk7t56e07s738bk5eg).
- Player service: `spotimix-player`, id `srv-dckk81rl550s739vqp9g`, workspace SPOTIFY. Runs a Docker web service from `Dockerfile`, auto-deploys from `main`.
- Synx service: `synx`, id `srv-dcdtuhdg1s2s73fdsa20`, workspace **Render Hosting**. Auto-deploys from `nimbus-host`.
- To check if the latest code is live: list deploys for the service. `status: live` with the newest commit means it is running. `build_failed` means the last push did not compile. `build_in_progress` means wait.
- Build failures show in the deploy list, and the build log is in the Render logs with type `build`. TypeScript errors stop the build.
- The player bundle name (`index-XXXX.js`) changes whenever the code changes. If the browser still shows an old name, the browser is serving a cached copy: unregister the service worker and hard-reload.

## Environment variables that matter
- Synx: `PLAYER_ORIGIN` = `https://spotimix.ddns.net,https://spotimix-player-jlp9.onrender.com` (comma list, full https addresses). `PLAYER_UPSTREAM` = the single player address `https://spotimix-player-jlp9.onrender.com` (ONE address, no comma). `HIDE_PIN` is set. `DATABASE_URL` points to `synx-db` (free Postgres).
- Player: `VITE_SYNX_URL` = `https://synx.ddns.net` (build-time, must be set before deploy; Dockerfile passes it as a build arg).
- Never paste secret values into chat or code. Music keys start with `sk_`.

## Player architecture
- Vite + React + TypeScript + antd. Spotify UI components are kept from the original repo on purpose: `src/components/*`, `src/pages/*`, `src/store/*`. Do not delete them. Reuse them.
- `src/synx/client.ts`: calls Synx. Songs, library, play links, covers, playlists, upload. Names are cleaned with `cleanName` (strips track number and extension).
- `src/synx/player.ts`: the one `<audio>` element and the queue. Calls `recordPlay`.
- `src/synx/spotifyShim.ts`: answers the Spotify-shaped API requests the old screens make (`/me`, `/playlists`, `/albums`, `/artists`, `/search`, `/me/player/...`) from Synx data. Add new screen data here.
- `src/synx/artists.ts`: artist photos, saved to Synx.
- `src/synx/manage.ts`: delete songs.
- `src/App.tsx`: pushes the Synx player state into Redux `spotify.state` in Spotify's shape (`toSpotifyState`). Song rows read `track_window.current_track` (id, uri, name, album, artists) and `context.uri`. Missing fields cause `reading 'split'` / `reading 'url'` crashes. Keep every object complete.
- `src/components/Layout/index.tsx`: layout. Right column (`PlayingNow`) is always visible on desktop.
- `src/components/Layout/components/PlayingBar`: bottom bar.
- `src/components/Layout/components/Library/list/`: sidebar. `ListCards.tsx` draws list rows, `CompactCards.tsx` and `GridCards.tsx` (in `src/components/Lists/`) draw other views.
- `src/components/Modals/SettingsModal.tsx`: Settings: connection test, music key, upload, artist photos, delete songs.
- `src/components/Modals/EditPlaylistModal.tsx`: playlist "Edit details".
- `src/styles/`: `App.scss` (main), `variables.scss` (colours), `theme.css` (page text colour; loaded in `src/index.tsx`). `theme.scss` is an unused duplicate; ignore it.
- Service worker: `public/sw.js` (offline shell, saved songs). Registered in `src/index.tsx` under `BASE_URL`.

## Synx architecture
- Express server. `server/index.js` mounts routers. The music routes come first under `/api` so covers and audio (which carry no sign-in cookie) are not stopped by the sign-in checks of later routers. `app.use("/api/music", playerCors)` runs before them.
- `server/routes/music.js`: songs (only files with appProperties `source=spotimix`), link (checks Google Drive first, returns a signed play URL), cover (`/music/songs/:id/cover` returns a signed art URL), art (`/music/art/:id`, sends `Access-Control-Allow-Origin: *`), play (`/music/play/:id`, proxies Drive with Range support), playlists, upload (audio only, checked by file header, no overwrite, `folder` param makes subfolders under Music), artist image.
- `server/routes/library.js`: albums and artists. Uses song tags first, folder structure second.
- `server/routes/plays.js` + `services/plays.js`: play history (Jump back in).
- `server/routes/manage.js`: delete songs (audio only).
- `server/routes/artists.js`: artist photos, stored in Drive as `synx-artist-images.json`.
- `server/routes/hidden.js` + `services/hidden.js`: hidden items with a PIN (`HIDE_PIN`).
- `server/routes/player.js`: proxies `/player` to `PLAYER_UPSTREAM`.
- `server/services/meta.js`: caches durations, tags, art flags in `synx-meta.json` in Drive.
- `server/services/art.js`: reads cover art from ID3 APIC (MP3) or covr (M4A).
- `server/services/duration.js`: reads length from headers; reads tags for artist and album.
- `server/middleware/keyAuth.js`: `playerCors` (allowed origins from `PLAYER_ORIGIN`), `requireMusicAccess(perm)` (accepts a music key from an allowed origin, or the Synx sign-in on Synx's own origin).

## Known facts (verified in code)
- Song art and album covers: album cover = first song's embedded art link (`art` field). Works if the image loads.
- Upload duplicates: the player now renames a duplicate to `Name (2).mp3` (in progress, see Pending).
- The sidebar album rows show a note icon when the cover does not load. The note icon is not in `ListCards.tsx`; it is probably in `CompactCards.tsx` or `GridCards.tsx`.
- Art CORS errors (`No 'Access-Control-Allow-Origin'`) on `/api/music/art/...`: the Synx art route sets the header itself (commit `b1fa5f8`, live). The browser still reports it blocked. Not yet explained. The user said to leave CORS alone unless it is bothering them.
- The colour analyser (`imageAnyliser` chunk) requests covers with CORS enabled. Its caller is not yet located in the player source.
- Playback: the link route checks Drive first and returns Drive's real error message if Drive refuses. The user reported playback works now.
- Song count: 92 uploads showed 73 in the playlist. Cause: duplicate names were being skipped. Fix in progress: rename duplicates.

## Pending (as of the last session)
1. Duplicate uploads should rename to `Name (2).mp3` instead of skipping. Change the worker in `SettingsModal.tsx` (`uploadFiles`). The "skipped" text should be removed, and the info text under "Upload music" updated.
2. Album covers show a note fallback in the sidebar. Find the card that draws the note (`CompactCards.tsx` or `GridCards.tsx`) and make it show the album cover when one exists.
3. Colour analyser caller not located (only needed if the user asks about CORS).
4. Durations and artist photo flows were added; confirm they work.

## Working method that failed before (avoid)
- Do not guess which component draws something. Search the file list in the relevant folder first, then read the specific file.
- Do not edit a file without reading its current sha and content on the branch. Many files changed from other sessions. Always re-read before writing.
- Do not write a whole-file replacement from memory. Copy the current content.
- Do not claim a fix is live. Check the deploy status, then say so.

## Quick commands
- Read a file: GitHub tools `get_file_contents` with owner `moviewatcher1946-hue`, repo, branch, path.
- Write a file: `create_or_update_file` with the file's current `sha` (required for existing files).
- Render: `Render__list_services` (workspace required), `Render__list_deploys`, `Render__get_deploy`, `Render__list_logs` (type `build` or `error`).

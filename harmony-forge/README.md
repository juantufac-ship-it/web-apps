# Harmony Forge — *Forge your sound*

(formerly **Revamped Reverb**.) A browser vocal studio: record over a backing track, stack harmonies, punch in fixes, sing along to karaoke-style lyrics, ask an AI studio assistant for help, and publish remixes to a rated gallery. No build step, no external libraries or CDNs.

- Live: https://juantufac-ship-it.github.io/web-apps/harmony-forge.html (the old `revamped-reverb.html` URL serves the same app)
- Single-file bundle: `harmony-forge.html` (identical copy: `revamped-reverb.html`)

## Run locally

Microphone access needs **https** or **localhost**:

```bash
python3 -m http.server   # then open http://localhost:8000
```

Use headphones when recording over playback.

## 60-second start

1. **Backing track** → *Load backing track* (MP3/WAV/M4A/OGG…). Optional.
2. **Lyrics** → paste lyrics or import a `.txt` / `.lrc`, tap **Sing**.
3. **Record** on the Master Recording Deck (count-in is in the Transport panel).
4. **Overdub** harmonies, **Punch** fixes, then **Export mix (WAV)** or **Publish remix**.

## Features

### Master Recording Deck
- **Record** – new take over the backing track only (existing vocal takes stay silent).
- **Overdub** – new layer while the backing track and every existing take play.
- **Punch** – set a region with **Mark In / Mark Out** (from the playhead) or **shift-drag** the waveform (or turn on *Drag = punch region*). Punch starts 2 s before the region, auto punches out, trims the new take to the region and mutes the selected take (or the latest one) inside it. Mute/delete the punch take to hear the original again. Punch data travels with saved/exported sessions.
- **Waveform overview** – backing (teal), vocals (gold), punch region (red), lyric line ticks, live playhead. Click to seek; Play starts from the playhead; **⏮ 0:00** returns to zero.
- Recording button glows crimson while live.

### Backing track (100% client-side Web Audio)
- *Load backing track* decodes the file with `decodeAudioData`; name and duration shown; *Remove* clears it. It is remembered on this device (IndexedDB).
- Plays sample-locked with Play / Record / Overdub / Punch and seeks with the playhead.
- Faders: **Backing track** (+mute), **Live vocal monitor** (+mute; hear your mic with reverb — headphones only, muted by default), **Vocal takes level**.
- **Vocal ↔ backing sync** slider (−250…+250 ms, 5 ms steps): positive = vocals land later relative to the backing. Applies to playback, overdub, export and publish.
- **Export mix (WAV)** – offline `OfflineAudioContext` mixdown of audible takes (volume, punch mutes, reverb/delay sends) with optional backing track → `harmony-forge-<name>.wav` (16-bit stereo, 44.1 kHz).

### Lyrics Mode (teleprompter + karaoke)
- Type/paste lyrics or **Import .txt / .lrc** from disk (no online lyric lookup). **Edit** / **Sing** toggle; saved in `localStorage`.
- **Karaoke word highlighting**: unsung words dim grey, sung words glow gold (`#c9a06a`), the current word pulses.
- Supported timing:
  - Standard LRC: `[mm:ss.xx] line text` → word timings interpolated across the line window by word length.
  - Enhanced LRC: `[mm:ss.xx] <mm:ss.xx>word <mm:ss.xx>word` → exact per-word sync. `[offset:±ms]` honoured, metadata tags ignored.
  - Plain lyrics: auto-advance by **seconds per line** (1.5–10 s) or **bars per line at a BPM** (with **Tap tempo** or *= Count-in BPM*), plus a **lead-in** (0–15 s).
  - **Manual entry**: *Line timings* table (mm:ss.xx per line) or type `<mm:ss.xx>` tags before words.
- **Tap-to-Stamp mode**: starts playback (backing track in your headphones); press **Stamp line** or **Space** as each line begins; *Undo stamp*; *Finish* saves `[mm:ss.xx]` tags. **Export .lrc** saves `harmony-forge-<name>.lrc`.
- **Tap any line to seek** there (playback restarts from that line). Prev/Next buttons; in full screen use arrow keys and Space for play/stop.
- **Full-screen teleprompter** with huge lines, gold active line and smooth auto-scroll locked to the transport (play, record, overdub, punch). Esc exits.

### AI Studio (slide-out drawer)
- Open with **AI Studio** in the header. Streaming replies (SSE `stream: true`, falls back to plain JSON).
- Chips: *Suggest a harmony*, *Check my pitch* (the app measures pitch of your latest/selected take and sends the numbers), *Warm vocal reverb settings*, *Write a 4-bar bridge*, *Fix muddy takes*.
- Sends live studio context (reverb/delay, tracks, backing track, sync offset, punch region, lyrics + current line).
- Chat history kept in `localStorage`; Clear button.
- **Settings**: *Cloudflare Worker* URL (recommended, also powers the public gallery) or *Direct* OpenAI-compatible mode (base URL + key + model stored only in this browser — not recommended on a public page).

### Remix Gallery & 1–10 leaderboard
- **Publish remix** on the deck → title + artist/handle → renders the WAV mix → publishes → share link `…/harmony-forge.html#remix=<id>`. `#gallery` opens the gallery.
- Cards: title, artist, audio preview, average score /10, vote count, recent one-line comments; 1–10 rating buttons + optional comment; one vote per device (and per IP on the Worker).
- Per-song grouping with **Song** filter and **Top rated** (avg desc, then votes desc) / **Most votes** / **Newest** sort.
- **Local-first**: with no Worker URL, remixes (IndexedDB audio) and ratings (localStorage) work on this device immediately. With a Worker URL, the gallery is public.

### Still here from Revamped Reverb
Multi-take recording, play-while-record, latency calibration and per-output offsets, count-in and metronome, monitor mode, arranger drag/trim, per-track volume/mute/solo/octave shift/sends, Reverb + Delay, IndexedDB sessions, JSON export/import, diagnostics.

## Cloudflare Worker setup (AI key + public gallery) — free tier

Files: `worker/harmony-forge-worker.js` (AI proxy + gallery API), `worker/wrangler.toml`, and `worker/ai-proxy.js` (AI-only alternative).

```bash
npm install -g wrangler        # or use npx wrangler
cd worker
wrangler login
wrangler kv namespace create REMIXES          # copy the id into wrangler.toml
wrangler r2 bucket create harmony-forge-audio # enable R2 in the dashboard first (free 10 GB)
wrangler secret put AI_API_KEY                # paste your xAI / OpenAI / OpenRouter key
# optional: edit AI_BASE_URL / AI_MODEL / ALLOWED_ORIGIN in wrangler.toml
#   xAI:        https://api.x.ai/v1           model grok-3-mini
#   OpenAI:     https://api.openai.com/v1     model gpt-4o-mini
#   OpenRouter: https://openrouter.ai/api/v1  model of your choice
wrangler deploy                               # prints https://harmony-forge.<you>.workers.dev
```

Then in the app: **AI Studio → Settings → Worker URL** = that `workers.dev` URL → *Save settings*. AI chat uses `POST /api/ai`; Publish/Gallery use `/api/remixes`, `/api/audio/:id`, `/api/remixes/:id/rate`. When everything works, set `ALLOWED_ORIGIN = "https://juantufac-ship-it.github.io"` and redeploy. The API key stays a Worker secret and never reaches the browser.

Dashboard alternative: Workers & Pages → Create Worker → paste `harmony-forge-worker.js` → Settings → Variables: add secret `AI_API_KEY`, vars `AI_BASE_URL`, `AI_MODEL`; Bindings: KV `REMIXES`, R2 `AUDIO`.

## Known limitations
- `getUserMedia` needs HTTPS/localhost; device latency varies (use calibration and the sync slider).
- Punch replaces audio in playback/mixdown by muting the target take inside the region (non-destructive).
- The backing track is not stored inside exported session JSON (reload it on another device).
- Local gallery items exist only on the device that published them; public sharing needs the Worker.
- Only publish material you have the rights to share.

## Files
- `index.html`, `style.css`, `app.js` — the app (generated by `build.py` from `src/`)
- `src/core.js`, `src/core.css`, `src/body.html` — the original recorder core; `src/studio-*.js`, `src/studio.css`, `src/hf-*.html` — Harmony Forge layer
- `build.py` — patches + bundles into `harmony-forge.html` / `revamped-reverb.html`, makes `icon-180.png` / `icon-512.png`
- `icon.png` — app icon
- `worker/` — Cloudflare Worker

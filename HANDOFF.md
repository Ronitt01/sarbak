# SARBAK — handoff (updated Sun 29 Nov 2026)

Pick up here. Deadline: **Mon 30 Nov, code freeze 12 pm, submit by 6 pm** (hard cutoff 11:59 pm, one submission).

## Where things stand

SARBAK (*Saboot Rahega, Bas Kaho · Rider ka Black Box*) is built on the earlier Bas Bol Do prototype. Every P0 rider and union feature works, plus every SARBAK step and the P1 extras: ledger view with live tamper demo, demo history, Claude screenshot reading, group alert, recorded-voice playback. Everything below was checked with `npm run check`, in the browser, and in a fresh Docker build.

Committed locally on `master`. **The push to a public GitHub repo is still pending**: the GitHub CLI wasn't signed in on this laptop.

## Run it

```sh
docker compose up --build      # http://localhost:3000, no .env or keys needed
npm run check                  # evidence + ledger + the full demo story (throwaway data)
npm run dev                    # local dev on :3000
```

- Use **Node 22.13 or newer**; the app needs the built-in `node:sqlite`. This laptop has two Nodes: `C:\Program Files\nodejs` (v26, fine) and an nvm one (v22.12, too old). The preview config in `../.claude/launch.json` points at the Program Files `npm.cmd` for this reason.
- Docker and the dev server both use port 3000. Stop one before starting the other (`docker compose down`).
- **Reset demo** (button in the rider chat, or `POST /api/reset`) wipes all messages, items, entries and cases.

## What's built

| Area | Where |
|---|---|
| Rider chat: consent, profile, statement, read-back, screenshot mismatch, block questions, file it, outcome | `src/lib/chat/engine.ts`, `src/app/rider/chat.tsx` |
| **Delivery Diary:** photo + note within 3 min → sealed `SRB-` entry. Location prompt when left with security or a neighbour; one reminder, then "voice only" | `engine.ts` (search "Delivery Diary") |
| **Hash-chain ledger:** sealing, chain verification, tamper and restore (demo only, mock mode) | `src/lib/ledger.ts` |
| **Proof lookup:** after "When did it happen?", pulls entries for the block day and the day before, links them to the case | `engine.ts` (`block_when`), `createCase` |
| Rule check (Telangana; Karnataka and Tamil Nadu off) | `src/lib/rules.ts`, `rules/*.json` |
| Complaint PDF: English + rider's language, sealed-deliveries section, QR per entry | `src/lib/pdf.ts` |
| Union inbox, case detail (Verify all, outcomes, chain status per entry) | `src/app/union/**`, `src/lib/union.ts` |
| **Public verify page:** existence, time and integrity only; never the photo, note or location | `src/app/verify/[id]/page.tsx` |
| Status page (only shows "Live" for code that exists) | `src/app/status`, `src/lib/config.ts` |
| Language detection, rule-based extraction, bot lines in en/hi/te | `src/lib/chat/{lang,extract,strings}.ts` |

## Next, in order

1. **Push (gate).** Run `gh auth login`, then `gh repo create sarbak --public --source . --push` (or add any public remote and `git push -u origin master`). Open the repo in a private window to confirm it's public.
2. **Fresh-clone test on a friend's laptop (gate):** clone, `docker compose up`, home screen within 3 minutes, no `.env`.
3. **Real-device test:** mic, camera and location on a phone on the same network.
4. **Monday:** code freeze at 12 pm, then the video, the deck and submission by 6 pm.

New since the first handoff, all checked by `npm run check` (now four scripts), in the browser and in Docker:
- `/union/ledger`: the chain view, with Tamper and Restore (mock mode), linked from the inbox header.
- The "Load yesterday's deliveries" demo chip (mock mode, after consent) seals two back-dated entries. It's a chip rather than automatic seeding on reset, because seeding before consent would break the "nothing saved before consent" rule.
- Claude screenshot reading (`src/lib/screenshots.ts`, `claude-opus-5-5` with structured output) runs when `ANTHROPIC_API_KEY` is set and `MOCK_MODE=false`. It hasn't been called with a real key yet.
- Group alert in the inbox from six seeded Kondapur riders (`ensureGroupSeed` / `groupAlerts` in `src/lib/union.ts`). Ravi can forward "Sample: rate card" to join it.
- Recorded voices: drop the files in `public/voices/` (naming rules are in the README there).
- **Real WhatsApp channel** (`src/lib/whatsapp.ts`, webhook at `/api/whatsapp`): off unless all four `WHATSAPP_*` values are set. It checks Meta's signature, skips retried deliveries, and pushes union outcomes to the rider. `scripts/whatsapp-check.mts` replays Meta-shaped webhooks with the network mocked; it has **not** run against Meta yet. Setup steps are in the README, under "Real WhatsApp".

## Not verified yet

- Real **mic, camera and GPS on a phone**. The browser pane blocks them; only the fallbacks were tested.
- Browser speech recognition for Telugu/Hindi on the demo browser.
- **Sarvam speech-to-text with a real key** (`src/lib/speech.ts`, model `saaras:v4`, `translit` mode). Written, never called.
- A full Hindi complaint PDF (Telugu is checked).
- Viewing the PDF's QR page visually. The link is confirmed in the file, but the browser pane downloads PDFs instead of showing them.
- **Telangana rule values** in `rules/telangana.json` (section number, 7 days' notice) are still marked TODO.

## Gotchas learned the hard way

- **Local data lives in `~/.sarbak/data`**, not the project. SQLite touches its files on every read, and inside the project the dev server reloaded in a loop. Docker uses the `bbd-data` volume at `/data`. The old `bas-bol-do/data` folder is unused leftovers and safe to delete.
- **Schema changes:** bump `SCHEMA_VERSION` in `src/lib/db.ts` (now 4). Old demo databases are wiped and rebuilt automatically; there are no migrations.
- **Evidence files are revalidated on every view** (ETag = fingerprint). Don't reintroduce long caching: "Reset demo" reuses IDs, and a cached copy would hide a tampered file. A browser that loaded evidence from an older build may need one cache clear.
- **`PUBLIC_URL`** (default `http://localhost:3000`) is what the QR codes point at. Set it when hosting or when `PORT` isn't 3000.
- **Next 16:** Cache Components is deliberately off, and the root layout is `force-dynamic`. Read `node_modules/next/dist/docs/` before using a Next API; it differs from older versions (`retry` in `error.tsx`, `refresh()` in server actions, `RouteContext`/`PageProps` types via `next typegen`).
- **Wording rules:** every legal line says "may". The app records outcomes; it doesn't cause them. The deck must match the code: WhatsApp, Claude, Sarvam voice and the deadline tracker are "next".

## Team tasks (no code)

- [ ] 3–4 real handover photos: a parcel at a door or gate, no faces. Replace `public/samples/handover-{gate,door}.svg`; if they're `.jpg`, update the names in `src/lib/screenshots.ts`.
- [ ] Record the fixed bot lines in Telugu and Hindi.
- [ ] Verify the Telangana rule numbers and the SARBAK doc's sources (Siasat on seven days' notice, Meta's 1 Oct pricing).
- [ ] Rewrite the 3-minute video script: seal tonight → blocked tomorrow → proof pulled → union verifies (tamper demo) → "Your ID is back" → `docker compose up`.
- [ ] Deck after the freeze, from the "built now vs next" table in the SARBAK doc.
- [ ] Optional: hosted live link (set `PUBLIC_URL`).

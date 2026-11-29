# SARBAK — Saboot Rahega, Bas Kaho

Rider ka Black Box. A rider's handover photo and voice note are sealed into a tamper-evident ledger at the moment of delivery. When an ID is blocked, the proof is ready, the state rule is checked, and the rider's union gets a complete case and records the outcome.

## Run

```sh
docker compose up
```

Open http://localhost:3000. No `.env` file and no API keys are needed.

## Environment (all optional)

Copy `.env.example` to `.env` to change anything.

| Variable | Default | Effect |
| --- | --- | --- |
| `SARVAM_API_KEY` | empty | Sarvam speech-to-text and voice. Empty = browser speech, then demo phrases |
| `ANTHROPIC_API_KEY` | empty | Claude screenshot reading and fact extraction. Empty = rule-based extractor |
| `MOCK_MODE` | `true` | `true` never calls paid APIs, even with keys set. A service is Live only with its key and `MOCK_MODE=false` |
| `PORT` | `3000` | Host port |

`/status` shows each service as Mock, Live or "key not set", and has a hash self-test.

## Demo walkthrough (rider side)

Open `/rider`. In mock mode, demo phrase chips stand in for speech:

1. **Consent** – tap "Haan". Nothing is saved before this.
2. **Profile** – name, app and store; a missing field gets one question; read back to confirm.
3. **Delivery Diary** – after each delivery, a handover photo ("Sample photo: gate") and a note ("Order 4821, gate 3 security ko diya") in either order, within 3 minutes. They are sealed together as one `SRB-` entry in a hash-chain ledger; a parcel left with security or a neighbour gets a one-tap location request. With no photo, SARBAK reminds once, then keeps the note as "voice only, not sealed". For the demo, the chip **"Load yesterday's deliveries"** (mock mode, after consent) seals two back-dated entries so the block story has history.
4. **Statement** – a voice note or phrase is saved with an ID, server time and SHA-256, then its numbers are read back.
5. **Screenshot** – "Sample: order screenshot". If its time differs from the statement, the bot asks which is right and saves the answer as a correction linked to the original.
6. **Block** – "ID block ho gaya…" starts three questions, then the Telangana notice check (always "may", never a verdict).
7. **File it** – a three-line summary; only an explicit yes creates the case and the bilingual PDF.
8. **Outcome** – when the union records one, the chat shows it within a few seconds.

Then open `/union` (Salma, the union case-worker; a role switch stands in for login):

9. **Inbox** – counters for cases filed, IDs restored and ₹ recovered; new cases appear within 5 seconds. **Group alerts** show when riders at one store forward the same rate card ("Kondapur store: 6 riders report the same pay cut since Monday"): matched on the values read from the screenshot, counted per rider, never named. Six Kondapur riders are seeded in mock mode.
10. **Case detail** – the rider's own words, machine-read facts, corrections, the rule flag and the PDF. **Verify all fingerprints** re-hashes every stored file; a changed file shows "Changed since arrival".
11. **Outcome** – ID restored, pay recovered (₹) or rejected. One per case; the rider's chat and the counters update.
12. **Ledger** (`/union/ledger`) – the whole hash chain, green when intact. In mock mode, **Tamper with an entry** changes one byte of the oldest photo and the chain turns red from that link; **Restore** puts it back. Each entry also has a public check page, `/verify/SRB-0001`, which the PDF's QR codes open.

Speech has three layers: Sarvam (key and `MOCK_MODE=false`), the browser's speech recognition, then demo phrases. Recordings are fingerprinted as the exact bytes received; demo phrases are saved as text. "Reset demo" in the chat header wipes everything for a retake.

## Develop

```sh
npm install
npm run dev      # http://localhost:3000
npm run check    # evidence engine + the full demo story, no keys needed
```

Needs Node 22.13+ (uses the built-in `node:sqlite`; Docker uses Node 24). Data lives in `~/.sarbak/data` locally (outside the project, so the dev server doesn't reload on every database read; set `DATA_DIR` to move it) and on the `bbd-data` volume in Docker. `POST /api/reset` wipes demo data.

## Optional live services

- `ANTHROPIC_API_KEY` + `MOCK_MODE=false`: Claude (`claude-opus-5-5`) reads uploaded PNG/JPEG/WebP screenshots (order ID, time, status, payout, block reason, rate card). Bundled samples always use fixtures.
- `SARVAM_API_KEY` + `MOCK_MODE=false`: Sarvam speech-to-text for voice notes.
- Recorded voices: put the team's recordings of fixed bot lines in `public/voices/` (see the README there). Play uses them before the browser voice.

## Real WhatsApp (optional)

The same conversation engine also runs behind the WhatsApp Cloud API. With no WhatsApp values set, nothing changes.

1. In the Meta developer dashboard, create an app, add **WhatsApp**, and note the test number's **Phone number ID**, a **temporary access token** (it lasts 24 hours) and the app's **App secret**. Add and verify the phones you will message from.
2. Choose any string as a **verify token**, then set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` in `.env` (see `.env.example`), and set `PUBLIC_URL` to your public address so verify links and PDF links work on the phone.
3. Expose the app over HTTPS, for example `cloudflared tunnel --url http://localhost:3000`, and register `https://<tunnel>/api/whatsapp` with the verify token as the webhook in Meta; subscribe to `messages`.
4. `/status` shows "WhatsApp channel: Live".

How it maps: text, voice notes, photos (a caption becomes the note; caption "screenshot" for app screenshots), shared locations and reply-button taps go in; replies come back as text, reply buttons, or a location request. Outcomes the union records are pushed to the rider. Voice notes need `SARVAM_API_KEY` and `MOCK_MODE=false` to be transcribed; without them, type the note or put it in the photo caption.

Prototype limits: every WhatsApp sender is treated as the one demo rider (Ravi); the diary's 3-minute reminder reaches WhatsApp only on the rider's next message; replies outside WhatsApp's 24-hour window would need approved templates.

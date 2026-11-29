# Recorded bot voices

Drop the team's recordings here as `<line>.<lang>.<ext>`, for example `consent_ask.te.mp3` or `diary_photo_first.hi.m4a`.
`<line>` is a key from `src/lib/chat/strings.ts`; `<lang>` is `te`, `hi` or `en`; `.mp3`, `.m4a`, `.ogg` and `.webm` work.

Only fixed lines play a recording (lines without IDs, times or names in them, such as `consent_ask`, `profile_ask`,
`diary_photo_first`, `block_when`, `block_why`, `block_warned`, `outcome_restored`). Every other line, and any line
with no file here, falls back to the browser's voice.

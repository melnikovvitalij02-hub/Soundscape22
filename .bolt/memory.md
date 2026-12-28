# Project memory

## Product intent & audience

- **SoundScape Pro**: web platform + Telegram Mini App for music creation, social networking, and gamification.
- Core tools: BeatComposerPage (sequencer), AI recording studio, beat feed, user profiles with social features; «Горящие треки» trending section; communities, statistics, streams, charts, chats, games pages.
- Gamification via Gems currency; DB function for earning Gems on listens exists but is not yet wired to playback.
- **Soundscape Studio Pro**: professional browser studio (upgrade of Beat Maker Pro). Hard requirement: no generative AI music — only real WAV samples, classic digital synthesis, real-time DSP.
- Games section: user removed all arcades except **Gartic Sound**; sidebar item renamed «Gartic Sound». Removed games are fully gone from menu and UI — do not restore without request.

## Brand personality & voice

- Russian-language UI; assistant communicates with the user in Russian.
- Tone: production-quality, polished, non-generic.
- User values honesty about unimplemented features — no fake buttons, stubs, or silent failures; reports must list changed files and actually-run tests; no success claims without verification.

## Visual design & UX direction

- CSS custom-property theme variables for all blocks; no hardcoded palettes.
- React + Tailwind CSS + Lucide React icons; imports via `@/` alias (see `.bolt/prompt`).
- **Branding**: login/registration screen shows the new logo image plus «Soundscape Pro» wordmark in purple. The in-app header no longer has a logo button — logo belongs on the auth screen only.
- **Arc-shaped header navigation**: compact capsule-style menu with items along an arc and rounded pills — Лента, Студия, Микшер, Игры, Чарты, Чаты, Профиль; active item highlighted with theme color; icons only on phones. Hero «Слышно с первого касания» retained.
- Studio Pro: compact professional dark UI (~13px base, smaller knobs/headings), no page-level horizontal scroll — horizontal scroll only inside tracks/timeline with sticky track names; collapsible right track-settings panel; workspace zoom 50/75/100/150%; responsive single-column on tablets/phones.
- Studio page includes an embedded beat feed with in-place play/pause and «Удалить последний бит» action (with confirmation).
- Playback failures must surface clear user-facing messages (banner in feed/trending), never silent dead play buttons; AI cover generation falls back to a gradient with a warning on network errors.

## Decisions, constraints & rationale

- **Sample library**: 110 locally hosted WAVs, procedurally synthesized → own work, CC0; loads without VPN in Russia. Manifest with name/category/source/author/license; generator script kept in repo.
- **Audio engine**: pure Web Audio API chosen over Tone.js (installed but unused).
- **Publishing pipeline**: publishing auto-renders WAV and uploads to file storage; audio_url saved with track. Historical "silent beats" causes: recipes-only publishing; storage bucket lacking public read (rule since added).
- **Attach audio feature**: profile menu «Прикрепить аудио (WAV/MP3)» attaches to published beats, preserving likes/plays/rating/comments. Storage limits: 30 MB, WAV/MP3.
- **Bars/length system**: bar count changes go through a single engine function that resizes track step arrays and preserves notes/samples/effects; shrinking with content past boundary asks for confirmation. Root cause of old bugs: bar knob limited to 1–4 and didn't resize step arrays.
- Timeline editing grid is virtualized; editing impractical beyond ~32 bars even with zoom, though playback/export scale to 1024. Project save/load normalizes data for any bar count; playback reads per-step so bar changes apply live.
- Studio Pro is a separate page under «Творчество»; old Beat Maker Pro untouched — flows and DB compatibility preserved. Old Studio Pro publishes (no audio) unrecoverable except via attach-audio.
- Paid downloads: DB supports `paid` access level alongside `premium`/`nobody`. Project deletion in BeatComposerPage removes from DB and localStorage; privacy panel shared between DMs and profile; no auto-publishing.
- No proprietary VST plugins or copied plugin code/interfaces — own functional analogues only.
- **Typecheck debt cleared**: ~157 errors fixed down to 0 + successful build; fixed crash bugs on Сообщества/Статистика/Стримы/AI Студия pages, track-duplicate crash, duplicate keyboard note keys, preset type intersection bug, redundant reset-password branch in App.tsx.
- Bugfix guardrails: don't change design, synths, effects, WAV export, or sound engine; diagnose root cause first, minimal changes; end-to-end playback must be verified, not just build. No DB, auth/payments/domain/hosting/account changes without explicit user approval. Checkpoint archive (`checkpoint-studio-pro-20261218.zip`) in repo root for rollback.
- No new type-check errors (baseline 0).
- Implemented: 16-track sequencer (velocity, swing, mute/solo, pan, gain), sample preview + assignment, 6 genre patterns, 15 DSP effects, synths X1/FM/808/Wavetable, WAV export via offline render.
- Track publish dedup: republishing updates same track; publish modal preserves audio on update.

## Open questions & assumptions

- End-to-end verification requires the user to listen/click in a browser; user asked to verify fixed pages, track duplication, keyboard note play, and the new auth-screen branding.
- Piano Roll (mouse-drag note editing) deferred to stage 2; keyboard recording + velocity switching only.
- Gems-for-listens DB function ready but not wired; download gating from sequencer not yet implemented.
- Supabase assumed as DB/storage layer; localization dictionary assumed source for UI strings.
- External samples would require CC0/commercial license verification and local hosting.
# Project memory

## Product intent & audience

- **SoundScape Pro**: web platform + Telegram Mini App for music creation, social networking, and gamification.
- Core tools: BeatComposerPage (sequencer), AI recording studio, beat feed, user profiles with social features; «Горящие треки» trending section.
- Gamification via Gems currency; DB function for earning Gems on listens exists but is not yet wired to playback.
- **Soundscape Studio Pro**: professional browser studio (upgrade of Beat Maker Pro). Hard requirement: no generative AI music — only real WAV samples, classic digital synthesis, real-time DSP.

## Brand personality & voice

- Russian-language UI; assistant communicates with the user in Russian.
- Tone: production-quality, polished, non-generic.
- User values honesty about unimplemented features — no fake buttons, stubs, or silent failures; explicitly report what's not done and any hard limits.

## Visual design & UX direction

- Site uses CSS custom-property theme variables; all blocks must use these variables, not hardcoded palettes (so themes recolor together).
- React + Tailwind CSS + Lucide React icons only; imports via `@/` alias.
- Studio Pro: dark professional studio UI, colored tracks, rotating knobs, spectrum analyzer, virtual keyboard; responsive desktop/mobile; respect existing Soundscape themes.
- Playback failures should surface clear user-facing messages (e.g. banner in feed/trending), never silent dead play buttons.

## Decisions, constraints & rationale

- **Sample library**: 110 locally hosted WAVs, procedurally synthesized from scratch (sine sweeps, filtered noise, FM) → own work, CC0. Loads without VPN in Russia. Manifest with name/category/source/author/license per file; generator script kept in repo.
- **Audio engine**: pure Web Audio API chosen over Tone.js (installed but unused) — faster, covers all needs.
- **Publishing pipeline (post-fix)**: publishing from Studio Pro now auto-renders the same WAV as export (export mechanism untouched) and uploads it to file storage, so feed/trending players play real audio like regular beats. Root cause of "silent beats" bug: Studio Pro publish previously sent only track "recipes" (sample/preset names), no audio file; fallback players don't know studio instruments (X1/FM/808/samples).
- **Fallback playback limitation**: feed/trending players without audio_url cannot reproduce Studio Pro instruments; clear explanation shown instead of silence.
- **Studio Pro is a separate page** under «Творчество»; old Beat Maker Pro untouched — its save/publish/sample-pack flows and DB compatibility preserved.
- Implemented (stage 1): 16-track sequencer (velocity, swing, mute/solo, pan, gain), sample preview + track assignment, 6 genre patterns, 15 DSP effects with bypass on track/master chains, synths X1 (Bass/Lead/Pad/Pluck/Acid/Reese/Supersaw), FM, 808, Wavetable, WAV export via offline render.
- **Track publish dedup**: republishing a beat with an existing title updates the same track instead of duplicating; publish modal preserves audio on update.
- **Paid downloads**: DB supports `paid` access level alongside `premium`/`nobody`.
- Project deletion in BeatComposerPage removes from DB and localStorage; privacy panel shared between DMs and profile; no auto-publishing (explicit «Опубликовать» only).
- No proprietary VST plugins or copied plugin code/interfaces — own functional analogues only.
- Bugfix guardrails from user: don't change design, synths, effects, or WAV export; don't break regular beat playback; diagnose root cause first, then minimal changes; verify full cycle create → publish → playback after reload.
- Pre-existing type-check errors count as baseline (~158); don't introduce new ones.

## Open questions & assumptions

- **Piano Roll** (mouse-drag note editing) not yet implemented — deferred to stage 2; currently keyboard recording + velocity switching only.
- Audio quality needs human listening verification (assistant can't audition in browser).
- Gems-for-listens DB function ready but not wired to playback.
- Download gating from sequencer not yet implemented.
- Old Studio Pro publishes (e.g. test beat «Atmospheric House» by Vitakkss, 128 BPM) are unrecoverable — they stored no audio and no project data; fix requires republishing from Studio Pro.
- Supabase assumed as DB/storage layer (inferred, not explicitly stated); localization dictionary is the assumed source for UI strings.
- If external samples are ever added (sample.cloud, clipabay, phaseforge, freesound were considered), must verify CC0/commercial license and host locally.
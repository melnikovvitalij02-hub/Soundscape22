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

- Site uses CSS custom-property theme variables; all blocks must use these variables, not hardcoded palettes.
- React + Tailwind CSS + Lucide React icons only; imports via `@/` alias (see `.bolt/prompt` for global instructions).
- Studio Pro: dark professional studio UI, colored tracks, rotating knobs, spectrum analyzer, virtual keyboard; responsive desktop/mobile; respect existing Soundscape themes.
- Playback failures must surface clear user-facing messages (banner in feed/trending), never silent dead play buttons.

## Decisions, constraints & rationale

- **Sample library**: 110 locally hosted WAVs, procedurally synthesized (sine sweeps, filtered noise, FM) → own work, CC0; loads without VPN in Russia. Manifest with name/category/source/author/license; generator script kept in repo.
- **Audio engine**: pure Web Audio API chosen over Tone.js (installed but unused).
- **Publishing pipeline**: publishing (Studio Pro and legacy Beat Maker Pro) auto-renders WAV via the untouched export mechanism and uploads it to file storage; audio_url saved with track so all players (feed, trending, global charts) play real audio. Root causes of "silent beats": (1) publish previously sent only track recipes; (2) storage bucket policies allowed upload but **not public read** — files inaccessible via public URL even when uploaded; public read rule added.
- **Attach audio feature**: profile track menu item «Прикрепить аудио (WAV/MP3)» lets users attach a downloaded WAV to previously published beats; likes/plays/rating/comments preserved (only audio_url added).
- Old Studio Pro publishes (no audio, no project data) are unrecoverable except via the attach-audio feature.
- Storage limits: 30 MB, WAV/MP3; MIME types verified against app uploads.
- **Fallback playback limitation**: players without audio_url cannot reproduce Studio Pro instruments; clear explanation shown instead of silence.
- Studio Pro is a separate page under «Творчество»; old Beat Maker Pro untouched — its save/publish/sample-pack flows and DB compatibility preserved.
- Implemented (stage 1): 16-track sequencer (velocity, swing, mute/solo, pan, gain), sample preview + track assignment, 6 genre patterns, 15 DSP effects with bypass, synths X1 (Bass/Lead/Pad/Pluck/Reese/Supersaw etc.), FM, 808, Wavetable, WAV export via offline render.
- Track publish dedup: republishing a beat with existing title updates same track; publish modal preserves audio on update.
- Paid downloads: DB supports `paid` access level alongside `premium`/`nobody`.
- Project deletion in BeatComposerPage removes from DB and localStorage; privacy panel shared between DMs and profile; no auto-publishing.
- No proprietary VST plugins or copied plugin code/interfaces — own functional analogues only.
- Bugfix guardrails: don't change design, synths, effects, WAV export, or sound engine; don't break regular beat playback; diagnose root cause first, minimal changes; task not done until actual end-to-end playback verified (real publish → play test, not just successful build).
- Pre-existing type-check errors count as baseline (~158); don't introduce new ones.
- Fixed composer crash: dead effect referencing removed sample-pack loader; sample instruments now computed directly (all packs unlocked).

## Open questions & assumptions

- End-to-end playback verification requires the user to listen in browser (assistant can't audition); user asked to run full cycle: Studio Pro publish → reload → play in feed/trending; error banners now report specifics for diagnosis.
- Piano Roll (mouse-drag note editing) deferred to stage 2; currently keyboard recording + velocity switching only.
- Gems-for-listens DB function ready but not wired to playback; download gating from sequencer not yet implemented.
- Supabase assumed as DB/storage layer; localization dictionary assumed source for UI strings.
- External samples (sample.cloud, clipabay, phaseforge, freesound considered) would require CC0/commercial license verification and local hosting.
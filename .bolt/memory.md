# Project memory

## Product intent & audience

- **SoundScape Pro**: web platform + Telegram Mini App for music creation, social networking, and gamification.
- Core tools: BeatComposerPage (sequencer), AI recording studio, beat feed, user profiles with social features; «Горящие треки» trending section.
- Gamification via Gems currency; DB function for earning Gems on listens exists but is not yet wired to playback.
- **Soundscape Studio Pro**: professional browser studio (upgrade of Beat Maker Pro). Hard requirement: no generative AI music — only real WAV samples, classic digital synthesis, real-time DSP.

## Brand personality & voice

- Russian-language UI; assistant communicates with the user in Russian.
- Tone: production-quality, polished, non-generic.
- User values honesty about unimplemented features — no fake buttons, stubs, or silent failures; explicitly report what's not done and any hard limits. Reports must list changed files and actually-run tests; no success claims without verification.

## Visual design & UX direction

- CSS custom-property theme variables for all blocks; no hardcoded palettes.
- React + Tailwind CSS + Lucide React icons; imports via `@/` alias (see `.bolt/prompt` for global instructions).
- Studio Pro (current): compact professional dark UI (~13px base, smaller knobs/headings), no page-level horizontal scroll — horizontal scroll only inside tracks/timeline with sticky track names; collapsible right track-settings panel; workspace zoom 50/75/100/150%; responsive single-column on tablets/phones.
- Studio page now includes an embedded beat feed with in-place play/pause and a «Удалить последний бит» action (deletes user's newest published beat, with confirmation).
- Playback failures must surface clear user-facing messages (banner in feed/trending), never silent dead play buttons.

## Decisions, constraints & rationale

- **Sample library**: 110 locally hosted WAVs, procedurally synthesized → own work, CC0; loads without VPN in Russia. Manifest with name/category/source/author/license; generator script kept in repo.
- **Audio engine**: pure Web Audio API chosen over Tone.js (installed but unused).
- **Publishing pipeline**: publishing auto-renders WAV and uploads to file storage; audio_url saved with track. Historical "silent beats" causes: recipes-only publishing; storage bucket lacking public read (rule since added).
- **Attach audio feature**: profile menu «Прикрепить аудио (WAV/MP3)» attaches WAV/MP3 to published beats, preserving likes/plays/rating/comments.
- Storage limits: 30 MB, WAV/MP3; MIME types verified against app uploads.
- **Bars/length system (new)**: bar count changes (±, manual input, presets 4–256, up to 1024) go through a single engine function that resizes all track step arrays and preserves notes/samples/effects; shrinking with content past the boundary asks for confirmation. Root cause of old bugs: bar knob limited to 1–4 and didn't resize step arrays.
- Timeline editing grid is virtualized (renders only visible range) to handle large bar counts; honest limit noted: editing grid impractical beyond ~32 bars even with zoom, though playback/export scale to 1024.
- Project save/load normalizes data so projects of any bar count reopen correctly, including old saves.
- Playback reads the project per-step, so bar changes apply live without restart.
- Studio Pro is a separate page under «Творчество»; old Beat Maker Pro untouched — its save/publish/sample-pack flows and DB compatibility preserved.
- Old Studio Pro publishes (no audio) unrecoverable except via attach-audio.
- Paid downloads: DB supports `paid` access level alongside `premium`/`nobody`.
- Project deletion in BeatComposerPage removes from DB and localStorage; privacy panel shared between DMs and profile; no auto-publishing.
- No proprietary VST plugins or copied plugin code/interfaces — own functional analogues only.
- Bugfix guardrails: don't change design, synths, effects, WAV export, or sound engine; don't break regular beat playback; diagnose root cause first, minimal changes; end-to-end playback must be verified, not just build success. No DB changes, auth/payments/domain/hosting/account changes without explicit user approval. Checkpoint archive (`checkpoint-studio-pro-20261218.zip`, studio sources + sample manifest) exists in repo root for rollback.
- Pre-existing type-check errors are baseline (now ~157); don't introduce new ones.
- Implemented: 16-track sequencer (velocity, swing, mute/solo, pan, gain), sample preview + assignment, 6 genre patterns, 15 DSP effects, synths X1/FM/808/Wavetable, WAV export via offline render.
- Track publish dedup: republishing updates same track; publish modal preserves audio on update.
- Fixed composer crash: dead effect referencing removed sample-pack loader; sample instruments computed directly (all packs unlocked).

## Open questions & assumptions

- End-to-end playback/UI verification requires the user to listen and click in a browser (assistant can't audition); user asked to verify panels, bar grid, and embedded feed visually.
- Piano Roll (mouse-drag note editing) deferred to stage 2; keyboard recording + velocity switching only.
- Gems-for-listens DB function ready but not wired; download gating from sequencer not yet implemented.
- Supabase assumed as DB/storage layer; localization dictionary assumed source for UI strings.
- External samples (sample.cloud, clipabay, phaseforge, freesound considered) would require CC0/commercial license verification and local hosting.
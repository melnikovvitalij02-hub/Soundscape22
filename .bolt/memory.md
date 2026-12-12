# Project memory

## Product intent & audience

- **SoundScape Pro**: web platform + Telegram Mini App for music creation, social networking, and gamification.
- Core tools: BeatComposerPage (sequencer), AI recording studio, beat feed, user profiles with social features.
- Gamification via Gems currency; DB function for earning Gems on listens exists but is not yet wired to playback.
- Telegram channel: t.me/soundscapepro for project updates.
- **Soundscape Studio Pro** (new): upgrade of Beat Maker Pro into a professional browser studio. Hard requirement: no generative AI music — only real WAV samples, classic digital synthesis, and real-time DSP.

## Brand personality & voice

- Russian-language UI; assistant communicates in Russian with the user.
- Tone: production-quality, polished, non-generic.
- User values honesty about unimplemented features — no fake buttons, stubs, or non-working controls; explicitly report what's not done.

## Visual design & UX direction

- Site uses CSS custom-property theme variables; all blocks must use these variables, not hardcoded palettes (previously disjointed blocks migrated to shared variables so themes recolor together).
- Components: React + Tailwind CSS + Lucide React icons only; imports via `@/` alias.
- Studio Pro: dark professional studio UI, colored tracks, rotating knobs, spectrum analyzer, virtual keyboard; must stay responsive for desktop/mobile and respect existing Soundscape themes.

## Decisions, constraints & rationale

- **Sample library**: 110 locally hosted WAVs, procedurally synthesized from scratch (sine sweeps, filtered noise, FM — classic synthesis, no AI, no third-party audio) → own work, CC0. Loads without VPN in Russia. Manifest with name/category/source/author/license per file; generator script kept in repo for expansion.
- **Audio engine**: pure Web Audio API (AudioWorklet-capable) chosen over Tone.js even though Tone.js is installed — faster and covers all requirements.
- **Studio Pro is a new page** under "Творчество"; old Beat Maker Pro untouched — its save/publish/sample-pack flows and DB compatibility preserved.
- Implemented so far (stage 1): 16-track sequencer (velocity, swing, mute/solo, pan, gain), sample preview + track assignment, 6 genre patterns, all 15 DSP effects with bypass on track/master chains, synths X1 (Bass/Lead/Pad/Pluck/Acid/Reese/Supersaw), FM, 808, Wavetable (harmonic-table emulation), WAV export via offline render.
- Implementation order: sampler/library, Chorus/Phaser/Clipper, mixer, export first; then synths and remaining effects.
- **Track publish dedup**: republishing a beat with an existing title updates the same track instead of creating a duplicate.
- **Paid downloads**: DB supports `paid` access level alongside `premium`/`nobody`; publish modal writes paid price, preserves audio on update.
- Project deletion in BeatComposerPage removes from DB and localStorage; privacy panel shared between DMs and profile; no auto-publishing (explicit "Опубликовать" only).
- No proprietary VST plugins or copied plugin code/interfaces — own functional analogues only.

## Open questions & assumptions

- **Piano Roll** (mouse-drag note editing) not yet implemented — deferred to stage 2; currently keyboard recording + velocity switching only.
- Audio quality needs human listening verification (assistant can't audition in browser); user feedback on sample previews requested.
- Gems-for-listens DB function ready but not wired to playback.
- Download gating from sequencer not yet implemented.
- Supabase assumed as DB layer (inferred, not explicitly stated); localization dictionary is the assumed source for UI strings.
- Licensing caution: external sample sources (sample.cloud, clipabay, phaseforge, freesound) were listed as options but current library is fully self-synthesized; if external samples are added, must verify CC0/commercial license and host locally.
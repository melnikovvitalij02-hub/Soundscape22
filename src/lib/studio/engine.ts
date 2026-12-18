// Soundscape Studio Pro — project model, realtime scheduling, offline rendering.

import { buildEffectChain, type EffectState } from './effects';
import { playSynthNote, type SynthPreset, SYNTH_PRESETS, midiToFreq } from './synths';
import { decodeSampleFor } from './sampleLibrary';

export type TrackInstrument =
  | { kind: 'sample'; file: string }
  | { kind: 'synth'; presetId: string };

export type StudioStep = { on: boolean; velocity: number; midi?: number };

export type StudioTrack = {
  id: string;
  name: string;
  color: string;
  instrument: TrackInstrument;
  steps: StudioStep[];          // length = stepsPerBar * bars
  volume: number;               // 0..1
  pan: number;                  // -1..1
  muted: boolean;
  solo: boolean;
  effects: EffectState[];
};

export type StudioProject = {
  name: string;
  bpm: number;
  bars: number;
  stepsPerBar: number;
  swing: number;                // 0..1
  tracks: StudioTrack[];
  masterEffects: EffectState[];
  masterVolume: number;
};

export const TRACK_COLORS = [
  '#4FACFE', '#00D9C0', '#FBBF24', '#F97316', '#EF4444', '#10B981',
  '#38BDF8', '#F472B6', '#A3E635', '#FB923C', '#34D399', '#22D3EE',
];

export function makeDefaultProject(name = 'Новый проект'): StudioProject {
  return {
    name,
    bpm: 120,
    bars: 2,
    stepsPerBar: 16,
    swing: 0,
    tracks: [],
    masterEffects: [],
    masterVolume: 0.9,
  };
}

export function makeStep(on = false): StudioStep {
  return { on, velocity: 1 };
}

// Max bars the UI allows. 1024 bars = 16384 steps per track (16 steps/bar);
// realtime playback schedules step-by-step so it stays cheap, but grid rendering
// and offline render scale linearly — 1024 is a hard usability/latency ceiling.
export const MAX_BARS = 1024;

// Normalize a project after any bars change: keeps every existing step intact,
// pads new tracks/steps, trims steps beyond the new length.
export function resizeProjectBars(project: StudioProject, nextBars: number): StudioProject {
  const bars = Math.max(1, Math.min(MAX_BARS, Math.round(nextBars)));
  if (bars === project.bars) return project;
  const total = project.stepsPerBar * bars;
  return {
    ...project,
    bars,
    tracks: project.tracks.map((tr) => {
      if (tr.steps.length === total) return tr;
      if (tr.steps.length > total) return { ...tr, steps: tr.steps.slice(0, total) };
      const pad = Array.from({ length: total - tr.steps.length }, () => makeStep(false));
      return { ...tr, steps: [...tr.steps, ...pad] };
    }),
  };
}

// True if any track has a note beyond the given bar count (used to warn before trimming).
export function notesExistBeyondBar(project: StudioProject, bars: number): boolean {
  const limit = project.stepsPerBar * bars;
  return project.tracks.some((tr) => tr.steps.some((s, i) => i >= limit && s.on));
}

export function presetById(id: string): SynthPreset {
  return SYNTH_PRESETS.find((p) => p.id === id) ?? SYNTH_PRESETS[0];
}

type PlayEvent = { time: number; track: StudioTrack; step: StudioStep; index: number };

// Schedule one full pass of the project into any BaseAudioContext (realtime or offline).
// Returns dispose function that stops any LFOs and disconnects everything.
export function scheduleProject(
  ctx: BaseAudioContext,
  project: StudioProject,
  destination: AudioNode,
  startAtTime: number,
): () => void {
  const master = ctx.createGain();
  master.gain.value = project.masterVolume;
  const analyserTap = ctx.createGain();
  master.connect(analyserTap);
  analyserTap.connect(destination);

  const masterDispose = buildEffectChain(ctx, analyserTap, master, project.masterEffects);

  const trackDisposes: (() => void)[] = [];
  const anySolo = project.tracks.some((t) => t.solo);

  const trackOutputs: Record<string, AudioNode> = {};
  const events: PlayEvent[] = [];
  const stepDur = 60 / project.bpm / 4;
  const totalSteps = project.stepsPerBar * project.bars;

  project.tracks.forEach((track) => {
    if (track.muted || (anySolo && !track.solo)) return;
    const trackGain = ctx.createGain();
    trackGain.gain.value = track.volume;
    const panner = ctx.createStereoPanner();
    panner.pan.value = track.pan;
    const trackOut = ctx.createGain();
    trackOut.connect(panner);
    panner.connect(trackGain);
    trackGain.connect(analyserTap);
    const dispose = buildEffectChain(ctx, trackOut, trackGain, track.effects);
    trackDisposes.push(dispose);
    trackOutputs[track.id] = trackOut;

    track.steps.forEach((step, i) => {
      if (!step.on) return;
      const swingOffset = i % 2 === 1 ? project.swing * stepDur * 0.5 : 0;
      events.push({ time: startAtTime + i * stepDur + swingOffset, track, step, index: i });
    });
  });

  events.forEach(({ time, track, step }) => {
    const dur = stepDur * 2;
    const velocity = Math.max(0.05, Math.min(1, step.velocity));
    if (track.instrument.kind === 'sample') {
      // Async decode, then route into the same per-track output so track effects apply
      decodeSampleFor(ctx, track.instrument.file).then((buf) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = step.midi ? Math.pow(2, (step.midi - 60) / 12) : 1;
        const g = ctx.createGain();
        g.gain.value = velocity;
        src.connect(g);
        g.connect(trackOutputs[track.id] ?? analyserTap);
        src.start(Math.max(ctx.currentTime, time));
      }).catch(() => undefined);
    } else {
      const preset = presetById(track.instrument.presetId);
      playSynthNote(ctx, trackOutputs[track.id] ?? analyserTap, preset, step.midi ?? 60, Math.max(ctx.currentTime, time), dur, velocity);
    }
  });

  return () => {
    masterDispose();
    trackDisposes.forEach((d) => d());
  };
}

// Offline render used by the WAV exporter
export async function renderProject(ctx: OfflineAudioContext, project: StudioProject): Promise<AudioBuffer> {
  scheduleProject(ctx, project, ctx.destination, 0);
  return ctx.startRendering();
}

// Project save shape: full studio project under 'studioPro', steps normalized to bars
export function serializeProject(project: StudioProject): StudioProject {
  return {
    ...project,
    tracks: project.tracks.map((tr) => ({
      ...tr,
      steps: tr.steps.slice(0, project.stepsPerBar * project.bars),
    })),
  };
}

// Restore a saved project: pads steps if the save predates a longer format
export function deserializeProject(raw: unknown): StudioProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<StudioProject>;
  if (!p || typeof p.bpm !== 'number' || !Array.isArray(p.tracks)) return null;
  const stepsPerBar = p.stepsPerBar || 16;
  const bars = Math.max(1, Math.min(MAX_BARS, p.bars || 2));
  const total = stepsPerBar * bars;
  return {
    name: typeof p.name === 'string' ? p.name : 'Проект',
    bpm: p.bpm,
    bars,
    stepsPerBar,
    swing: typeof p.swing === 'number' ? p.swing : 0,
    masterVolume: typeof p.masterVolume === 'number' ? p.masterVolume : 0.9,
    masterEffects: Array.isArray(p.masterEffects) ? p.masterEffects : [],
    tracks: p.tracks.map((tr, i) => ({
      id: tr?.id ?? crypto.randomUUID(),
      name: tr?.name ?? 'Дорожка ' + (i + 1),
      color: tr?.color ?? TRACK_COLORS[i % TRACK_COLORS.length],
      instrument: tr?.instrument ?? { kind: 'synth', presetId: 'x1-lead' },
      steps: (() => {
        const src = Array.isArray(tr?.steps) ? tr.steps : [];
        const steps: StudioStep[] = src.slice(0, total).map((s) => ({ on: Boolean(s?.on), velocity: typeof s?.velocity === 'number' ? s.velocity : 1, midi: s?.midi }));
        while (steps.length < total) steps.push(makeStep(false));
        return steps;
      })(),
      volume: typeof tr?.volume === 'number' ? tr.volume : 0.8,
      pan: typeof tr?.pan === 'number' ? tr.pan : 0,
      muted: Boolean(tr?.muted),
      solo: Boolean(tr?.solo),
      effects: Array.isArray(tr?.effects) ? tr.effects : [],
    })),
  };
}

export { midiToFreq };

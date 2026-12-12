// Soundscape Studio Pro — synth voices. Pure Web Audio oscillators + classic synthesis,
// no generative AI, no external plugins.

export type Waveform = 'sawtooth' | 'square' | 'triangle' | 'sine' | 'noise';

export type SynthKind = 'analog' | 'fm' | 'sub808' | 'sampler' | 'wavetable';

export type SynthPreset = {
  id: string;
  name: string;
  kind: SynthKind;
  // Analog params
  osc2Wave?: Waveform;
  osc2Detune?: number;      // cents
  osc2Semitones?: number;
  unison?: number;          // 1..5 voices
  unisonSpread?: number;    // cents
  ampAttack?: number;
  ampDecay?: number;
  ampSustain?: number;
  ampRelease?: number;
  filterCutoff?: number;
  filterResonance?: number;
  filterEnv?: number;       // filter envelope amount (0..1)
  lfoRate?: number;
  lfoDepth?: number;
  portamento?: number;      // seconds
  // FM params
  fmRatio?: number;
  fmIndex?: number;
  // 808 params
  glide?: number;
  // Generic
  volume?: number;
};

export const SYNTH_PRESETS: SynthPreset[] = [
  { id: 'x1-bass', name: 'X1 Bass', kind: 'analog', osc2Wave: 'sawtooth', osc2Detune: 5, osc2Semitones: -12, ampAttack: 0.005, ampDecay: 0.15, ampSustain: 0.7, ampRelease: 0.12, filterCutoff: 900, filterResonance: 4, filterEnv: 0.5, volume: 0.85 },
  { id: 'x1-lead', name: 'X1 Lead', kind: 'analog', osc2Wave: 'square', osc2Detune: 8, ampAttack: 0.01, ampDecay: 0.2, ampSustain: 0.75, ampRelease: 0.2, filterCutoff: 3200, filterResonance: 2, filterEnv: 0.3, lfoRate: 5, lfoDepth: 0.1, volume: 0.7 },
  { id: 'x1-pad', name: 'X1 Pad', kind: 'analog', osc2Wave: 'sawtooth', osc2Detune: 15, unison: 3, unisonSpread: 18, ampAttack: 0.6, ampDecay: 0.5, ampSustain: 0.85, ampRelease: 1.2, filterCutoff: 1800, filterResonance: 1, volume: 0.55 },
  { id: 'x1-pluck', name: 'X1 Pluck', kind: 'analog', osc2Wave: 'triangle', ampAttack: 0.002, ampDecay: 0.25, ampSustain: 0.25, ampRelease: 0.3, filterCutoff: 4200, filterEnv: 0.6, volume: 0.75 },
  { id: 'x1-acid', name: 'X1 Acid', kind: 'analog', osc2Wave: 'sawtooth', ampAttack: 0.002, ampDecay: 0.3, ampSustain: 0.3, ampRelease: 0.1, filterCutoff: 350, filterResonance: 12, filterEnv: 0.85, volume: 0.7 },
  { id: 'x1-reese', name: 'X1 Reese', kind: 'analog', osc2Wave: 'sawtooth', osc2Detune: 35, ampAttack: 0.01, ampDecay: 0.2, ampSustain: 0.9, ampRelease: 0.15, filterCutoff: 700, filterResonance: 3, volume: 0.8 },
  { id: 'x1-supersaw', name: 'X1 Supersaw', kind: 'analog', osc2Wave: 'sawtooth', osc2Detune: 22, unison: 5, unisonSpread: 30, ampAttack: 0.02, ampDecay: 0.3, ampSustain: 0.8, ampRelease: 0.4, filterCutoff: 6500, volume: 0.6 },
  { id: 'fm-keys', name: 'FM Keys', kind: 'fm', fmRatio: 2, fmIndex: 2.5, ampAttack: 0.005, ampDecay: 0.4, ampSustain: 0.4, ampRelease: 0.3, volume: 0.65 },
  { id: 'fm-bell', name: 'FM Bell', kind: 'fm', fmRatio: 3.5, fmIndex: 5, ampAttack: 0.002, ampDecay: 1.2, ampSustain: 0.2, ampRelease: 0.8, volume: 0.6 },
  { id: 'sub808-classic', name: '808 Classic', kind: 'sub808', glide: 0.06, ampAttack: 0.004, ampDecay: 0.6, ampSustain: 0.6, ampRelease: 0.25, volume: 0.95 },
  { id: 'sub808-dist', name: '808 Distorted', kind: 'sub808', glide: 0.03, ampAttack: 0.004, ampDecay: 0.5, ampSustain: 0.5, ampRelease: 0.2, volume: 0.85 },
  { id: 'sampler-default', name: 'Drum Sampler', kind: 'sampler', volume: 0.9 },
  { id: 'wavetable-warm', name: 'Wavetable Warm', kind: 'wavetable', ampAttack: 0.05, ampDecay: 0.3, ampSustain: 0.7, ampRelease: 0.4, filterCutoff: 2800, volume: 0.7 },
];

export const midiToFreq = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

type Voice = { stop: (t: number) => void };

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

// Start a note; returns a handle that schedules the release. destination receives the signal.
export function playSynthNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  preset: SynthPreset,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  samplerBuffer?: AudioBuffer | null,
): Voice {
  const freq = midiToFreq(midi);
  const amp = ctx.createGain();
  amp.connect(destination);
  const { ampAttack = 0.01, ampDecay = 0.2, ampSustain = 0.7, ampRelease = 0.2, volume = 0.8 } = preset;
  const peak = volume * velocity;
  const sustainLevel = peak * ampSustain;

  const nodes: (OscillatorNode | AudioBufferSourceNode)[] = [];

  if (preset.kind === 'sampler') {
    if (samplerBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = samplerBuffer;
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, startTime);
      src.connect(g).connect(amp);
      src.start(startTime);
      nodes.push(src);
    }
  } else if (preset.kind === 'fm') {
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = freq;
    const modOsc = ctx.createOscillator();
    modOsc.type = 'sine';
    modOsc.frequency.value = freq * (preset.fmRatio ?? 2);
    const modGain = ctx.createGain();
    modGain.gain.value = freq * (preset.fmIndex ?? 2);
    modGain.gain.setValueAtTime(freq * (preset.fmIndex ?? 2), startTime);
    modGain.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.05), startTime + ampDecay * 2);
    modOsc.connect(modGain).connect(carrier.frequency);
    carrier.connect(amp);
    carrier.start(startTime); modOsc.start(startTime);
    nodes.push(carrier, modOsc);
  } else if (preset.kind === 'sub808') {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.6, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq, startTime + (preset.glide ?? 0.05));
    const drive = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) {
      const x = (i / 2047) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    drive.curve = curve;
    osc.connect(drive).connect(amp);
    osc.start(startTime);
    nodes.push(osc);
  } else if (preset.kind === 'wavetable') {
    // Emulated wavetable: oscillator with periodic wave from harmonics sweep
    const harmonics = new Float32Array(24);
    for (let h = 1; h <= 23; h++) harmonics[h] = 1 / h;
    const wave = ctx.createPeriodicWave(harmonics, new Float32Array(24), { disableNormalization: false });
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = preset.filterCutoff ?? 2800;
    osc.connect(filter).connect(amp);
    osc.start(startTime);
    nodes.push(osc);
  } else {
    // Analog X1
    const unison = Math.max(1, Math.round(preset.unison ?? 1));
    const spread = (preset.unisonSpread ?? 0) / 100;
    const detune = preset.osc2Detune ?? 0;
    const semis = preset.osc2Semitones ?? 0;
    const startFreq = preset.portamento ? freq : freq;

    for (let v = 0; v < unison; v++) {
      const voiceDetune = unison === 1 ? 0 : (v / (unison - 1)) * 2 - 1;
      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = startFreq;
      osc1.detune.value = voiceDetune * spread * 100;
      const osc2 = ctx.createOscillator();
      osc2.type = (preset.osc2Wave === 'noise' ? 'sawtooth' : preset.osc2Wave ?? 'square') as OscillatorType;
      osc2.frequency.value = startFreq * Math.pow(2, semis / 12);
      osc2.detune.value = voiceDetune * spread * 100 + detune;
      const mix = ctx.createGain();
      mix.gain.value = 0.5;
      osc1.connect(mix); osc2.connect(mix);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = preset.filterCutoff ?? 8000;
      filter.Q.value = preset.filterResonance ?? 1;
      if ((preset.filterEnv ?? 0) > 0) {
        const base = Math.max(80, filter.frequency.value);
        const peak = Math.min(16000, base * (1 + (preset.filterEnv ?? 0) * 6));
        filter.frequency.setValueAtTime(peak, startTime);
        filter.frequency.exponentialRampToValueAtTime(base, startTime + Math.max(0.05, ampDecay));
      }
      filter.connect(amp);
      mix.connect(filter);
      osc1.start(startTime); osc2.start(startTime);
      nodes.push(osc1, osc2);
    }

    if ((preset.lfoDepth ?? 0) > 0) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = preset.lfoRate ?? 5;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = (preset.lfoDepth ?? 0) * 30;
      lfo.connect(lfoGain);
      nodes.forEach((n) => {
        if ('detune' in n) lfoGain.connect((n as OscillatorNode).detune);
      });
      lfo.start(startTime);
      nodes.push(lfo);
    }
  }

  // ADSR
  amp.gain.setValueAtTime(0.0001, startTime);
  amp.gain.linearRampToValueAtTime(peak, startTime + ampAttack);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustainLevel), startTime + ampAttack + ampDecay);

  const stop = (t: number) => {
    const release = Math.max(0.02, ampRelease);
    amp.gain.cancelScheduledValues(t);
    amp.gain.setValueAtTime(Math.max(0.0001, amp.gain.value), t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + release);
    nodes.forEach((n) => { try { n.stop(t + release + 0.02); } catch { /* already stopped */ } });
    setTimeout(() => { try { amp.disconnect(); } catch { /* already disconnected */ } }, (t + release + 0.2) * 1000);
  };

  // Auto-release at the end of the scheduled note duration (caller may stop earlier)
  stop(startTime + duration);
  return { stop: (t: number) => stop(t) };
}

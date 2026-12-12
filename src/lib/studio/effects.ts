// Soundscape Studio Pro — DSP effects. Every effect builds on native Web Audio nodes,
// exposes an "enabled" bypass flag, and can be created for both realtime and offline contexts.

export type EffectParamDef = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
};

export type EffectId =
  | 'chorus' | 'phaser' | 'clipper' | 'analogDrive' | 'reverb' | 'delay' | 'djFilter'
  | 'sidechain' | 'eq' | 'compressor' | 'widener' | 'limiter' | 'bitcrusher' | 'flanger' | 'tremolo';

export type EffectState = {
  id: EffectId;
  enabled: boolean;
  params: Record<string, number>;
};

export type EffectContext = {
  ctx: BaseAudioContext;
  input: AudioNode;
  output: AudioNode;
};

export type EffectDef = {
  id: EffectId;
  name: string;
  params: EffectParamDef[];
  // Builds the effect nodes between input and output; returns a dispose function
  build: (fx: EffectContext, params: Record<string, number>) => () => void;
};

const defaultParams = (def: EffectDef): Record<string, number> =>
  Object.fromEntries(def.params.map((p) => [p.key, p.default]));

export function defaultEffectState(id: EffectId): EffectState {
  const def = EFFECT_DEFS.find((d) => d.id === id)!;
  return { id, enabled: false, params: defaultParams(def) };
}

export function defaultChain(): EffectState[] {
  return EFFECT_DEFS.map((d) => ({ id: d.id, enabled: false, params: defaultParams(d) }));
}

function makeImpulse(ctx: BaseAudioContext, duration: number, decay: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * duration));
  const impulse = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return impulse;
}

function makeCrushCurve(bits: number): Float32Array {
  const n = 8192;
  const curve = new Float32Array(n);
  const levels = Math.max(2, Math.pow(2, bits));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.round(x * levels) / levels;
  }
  return curve;
}

function makeClipCurve(drive: number, ceilingDb: number): Float32Array {
  const n = 8192;
  const curve = new Float32Array(n);
  const k = 1 + drive * 30;
  const ceiling = Math.pow(10, ceilingDb / 20);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    const driven = Math.tanh(x * k) / Math.tanh(k);
    curve[i] = Math.max(-ceiling, Math.min(ceiling, driven));
  }
  return curve;
}

export const EFFECT_DEFS: EffectDef[] = [
  {
    id: 'chorus',
    name: 'Hyper Chorus',
    params: [
      { key: 'rate', label: 'Скорость', min: 0.1, max: 8, step: 0.1, default: 1.5, unit: 'Гц' },
      { key: 'depth', label: 'Глубина', min: 0, max: 1, step: 0.01, default: 0.4 },
      { key: 'mix', label: 'Микс', min: 0, max: 1, step: 0.01, default: 0.5 },
      { key: 'voices', label: 'Голоса', min: 1, max: 3, step: 1, default: 2 },
    ],
    build: ({ ctx, input, output }, p) => {
      const voices = Math.max(1, Math.round(p.voices));
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const mix = p.mix;
      dry.gain.value = 1 - mix * 0.5;
      wet.gain.value = mix;
      dry.connect(output);
      wet.connect(output);
      input.connect(dry);
      const oscs: OscillatorNode[] = [];
      const delays: DelayNode[] = [];
      const lfoGains: GainNode[] = [];
      for (let v = 0; v < voices; v++) {
        const delay = ctx.createDelay(0.05);
        delay.delayTime.value = 0.015 + v * 0.008;
        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = p.rate * (1 + v * 0.13);
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = p.depth * 0.004;
        lfo.connect(lfoGain);
        lfoGain.connect(delay.delayTime);
        const pan = ctx.createStereoPanner();
        pan.pan.value = voices === 1 ? 0 : (v / (voices - 1)) * 2 - 1;
        delay.connect(pan);
        pan.connect(wet);
        input.connect(delay);
        oscs.push(lfo); delays.push(delay); lfoGains.push(lfoGain);
      }
      oscs.forEach((o) => o.start());
      return () => {
        oscs.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } });
        delays.forEach((d) => d.disconnect());
        lfoGains.forEach((g) => g.disconnect());
        dry.disconnect(); wet.disconnect();
      };
    },
  },
  {
    id: 'phaser',
    name: 'Pro Phaser',
    params: [
      { key: 'rate', label: 'Скорость', min: 0.05, max: 6, step: 0.05, default: 0.6, unit: 'Гц' },
      { key: 'depth', label: 'Глубина', min: 0, max: 1, step: 0.01, default: 0.6 },
      { key: 'stages', label: 'Ступени', min: 2, max: 8, step: 2, default: 4 },
      { key: 'feedback', label: 'Резонанс', min: 0, max: 0.9, step: 0.01, default: 0.4 },
    ],
    build: ({ ctx, input, output }, p) => {
      const stages = Math.max(2, Math.round(p.stages));
      const filters: BiquadFilterNode[] = [];
      for (let i = 0; i < stages; i++) {
        const f = ctx.createBiquadFilter();
        f.type = 'allpass';
        f.frequency.value = 400 + i * 350;
        f.Q.value = 0.7;
        filters.push(f);
      }
      for (let i = 0; i < stages - 1; i++) filters[i].connect(filters[i + 1]);
      const fb = ctx.createGain();
      fb.gain.value = p.feedback;
      filters[stages - 1].connect(fb);
      fb.connect(filters[0]);
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = p.rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = p.depth * 900;
      lfo.connect(lfoGain);
      filters.forEach((f) => lfoGain.connect(f.frequency));
      const out = ctx.createGain();
      input.connect(filters[0]);
      filters[stages - 1].connect(out);
      out.connect(output);
      lfo.start();
      return () => {
        try { lfo.stop(); } catch { /* already stopped */ }
        filters.forEach((f) => f.disconnect());
        fb.disconnect(); lfoGain.disconnect(); out.disconnect();
      };
    },
  },
  {
    id: 'clipper',
    name: 'Studio Clipper',
    params: [
      { key: 'drive', label: 'Сатурация', min: 0, max: 1, step: 0.01, default: 0.3 },
      { key: 'ceiling', label: 'Потолок', min: -12, max: 0, step: 0.5, default: -1, unit: 'дБ' },
      { key: 'oversample', label: 'Oversampling', min: 2, max: 4, step: 2, default: 4, unit: 'x' },
    ],
    build: ({ ctx, input, output }, p) => {
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeClipCurve(p.drive, p.ceiling);
      shaper.oversample = p.oversample >= 4 ? '4x' : '2x';
      input.connect(shaper);
      shaper.connect(output);
      return () => shaper.disconnect();
    },
  },
  {
    id: 'analogDrive',
    name: 'Analog Drive',
    params: [
      { key: 'gain', label: 'Перегрев', min: 0, max: 1, step: 0.01, default: 0.4 },
      { key: 'tone', label: 'Тон', min: 200, max: 12000, step: 100, default: 4500, unit: 'Гц' },
      { key: 'level', label: 'Уровень', min: 0, max: 1, step: 0.01, default: 0.8 },
    ],
    build: ({ ctx, input, output }, p) => {
      const shaper = ctx.createWaveShaper();
      const n = 8192;
      const curve = new Float32Array(n);
      const k = 1 + p.gain * 60;
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = Math.tanh(x * k);
      }
      shaper.curve = curve;
      shaper.oversample = '4x';
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = p.tone;
      tone.Q.value = 0.5;
      const level = ctx.createGain();
      level.gain.value = p.level;
      input.connect(shaper);
      shaper.connect(tone);
      tone.connect(level);
      level.connect(output);
      return () => {
        shaper.disconnect(); tone.disconnect(); level.disconnect();
      };
    },
  },
  {
    id: 'reverb',
    name: 'Club Reverb',
    params: [
      { key: 'size', label: 'Размер', min: 0.3, max: 6, step: 0.1, default: 2.2, unit: 'с' },
      { key: 'decay', label: 'Затухание', min: 1, max: 6, step: 0.1, default: 2.5 },
      { key: 'mix', label: 'Микс', min: 0, max: 1, step: 0.01, default: 0.3 },
    ],
    build: ({ ctx, input, output }, p) => {
      const convolver = ctx.createConvolver();
      convolver.buffer = makeImpulse(ctx, p.size, p.decay);
      const wet = ctx.createGain();
      const dry = ctx.createGain();
      wet.gain.value = p.mix * 0.8;
      dry.gain.value = 1 - p.mix * 0.4;
      input.connect(dry);
      dry.connect(output);
      input.connect(convolver);
      convolver.connect(wet);
      wet.connect(output);
      return () => {
        convolver.disconnect(); wet.disconnect(); dry.disconnect();
      };
    },
  },
  {
    id: 'delay',
    name: 'Stereo Delay',
    params: [
      { key: 'time', label: 'Время', min: 0.05, max: 1.2, step: 0.01, default: 0.375, unit: 'с' },
      { key: 'feedback', label: 'Обратная связь', min: 0, max: 0.85, step: 0.01, default: 0.35 },
      { key: 'pingpong', label: 'Ping-Pong', min: 0, max: 1, step: 1, default: 1 },
      { key: 'mix', label: 'Микс', min: 0, max: 1, step: 0.01, default: 0.35 },
    ],
    build: ({ ctx, input, output }, p) => {
      const dry = ctx.createGain();
      dry.gain.value = 1 - p.mix * 0.4;
      input.connect(dry);
      dry.connect(output);
      const pingpong = p.pingpong >= 1;
      const merge = ctx.createChannelMerger(2);
      const dl = ctx.createDelay(2);
      const dr = ctx.createDelay(2);
      const fb = ctx.createGain();
      fb.gain.value = p.feedback;
      const wet = ctx.createGain();
      wet.gain.value = p.mix * 0.9;
      input.connect(dl);
      if (pingpong) {
        dl.connect(merge, 0, 1);
        dl.connect(dr);
        dr.connect(merge, 0, 0);
        dr.connect(fb);
        fb.connect(dl);
      } else {
        input.connect(dr);
        dl.connect(merge, 0, 0);
        dr.connect(merge, 0, 1);
        dl.connect(fb); dr.connect(fb);
        fb.connect(dl); fb.connect(dr);
      }
      merge.connect(wet);
      wet.connect(output);
      dl.delayTime.value = p.time;
      dr.delayTime.value = pingpong ? p.time * 2 : p.time;
      return () => {
        dl.disconnect(); dr.disconnect(); fb.disconnect(); wet.disconnect(); dry.disconnect(); merge.disconnect();
      };
    },
  },
  {
    id: 'djFilter',
    name: 'DJ Filter',
    params: [
      { key: 'type', label: 'Тип', min: 0, max: 2, step: 1, default: 0 },
      { key: 'cutoff', label: 'Частота', min: 80, max: 18000, step: 100, default: 1200, unit: 'Гц' },
      { key: 'resonance', label: 'Резонанс', min: 0.1, max: 15, step: 0.1, default: 3 },
    ],
    build: ({ ctx, input, output }, p) => {
      const filter = ctx.createBiquadFilter();
      filter.type = p.type < 0.5 ? 'lowpass' : p.type < 1.5 ? 'highpass' : 'bandpass';
      filter.frequency.value = p.cutoff;
      filter.Q.value = p.resonance;
      input.connect(filter);
      filter.connect(output);
      return () => filter.disconnect();
    },
  },
  {
    id: 'sidechain',
    name: 'Sidechain Pump',
    params: [
      { key: 'amount', label: 'Глубина', min: 0, max: 1, step: 0.01, default: 0.6 },
      { key: 'rate', label: 'Скорость', min: 0.1, max: 8, step: 0.1, default: 2, unit: 'Гц' },
      { key: 'duration', label: 'Длина провала', min: 0.02, max: 0.5, step: 0.01, default: 0.18, unit: 'с' },
    ],
    build: ({ ctx, input, output }, p) => {
      const duck = ctx.createGain();
      duck.gain.value = 1 - p.amount * 0.5;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = p.rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = p.amount * 0.5;
      const bias = ctx.createConstantSource();
      bias.offset.value = 1 - p.amount * 0.5;
      lfo.connect(lfoGain);
      lfoGain.connect(duck.gain);
      bias.connect(duck.gain);
      input.connect(duck);
      duck.connect(output);
      lfo.start();
      bias.start();
      return () => {
        try { lfo.stop(); bias.stop(); } catch { /* already stopped */ }
        duck.disconnect(); lfoGain.disconnect(); bias.disconnect();
      };
    },
  },
  {
    id: 'eq',
    name: 'Parametric EQ',
    params: [
      { key: 'lowGain', label: 'Низ', min: -15, max: 15, step: 0.5, default: 0, unit: 'дБ' },
      { key: 'lowFreq', label: 'Частота низа', min: 40, max: 400, step: 10, default: 120, unit: 'Гц' },
      { key: 'midGain', label: 'Середина', min: -15, max: 15, step: 0.5, default: 0, unit: 'дБ' },
      { key: 'midFreq', label: 'Частота середины', min: 300, max: 5000, step: 100, default: 1000, unit: 'Гц' },
      { key: 'midQ', label: 'Q середины', min: 0.3, max: 8, step: 0.1, default: 1.2 },
      { key: 'highGain', label: 'Верх', min: -15, max: 15, step: 0.5, default: 0, unit: 'дБ' },
      { key: 'highFreq', label: 'Частота верха', min: 2000, max: 16000, step: 500, default: 6000, unit: 'Гц' },
    ],
    build: ({ ctx, input, output }, p) => {
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf'; low.frequency.value = p.lowFreq; low.gain.value = p.lowGain;
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking'; mid.frequency.value = p.midFreq; mid.gain.value = p.midGain; mid.Q.value = p.midQ;
      const high = ctx.createBiquadFilter();
      high.type = 'highshelf'; high.frequency.value = p.highFreq; high.gain.value = p.highGain;
      input.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(output);
      return () => { low.disconnect(); mid.disconnect(); high.disconnect(); };
    },
  },
  {
    id: 'compressor',
    name: 'Compressor',
    params: [
      { key: 'threshold', label: 'Порог', min: -60, max: 0, step: 1, default: -24, unit: 'дБ' },
      { key: 'ratio', label: 'Компрессия', min: 1, max: 20, step: 0.5, default: 4, unit: ':1' },
      { key: 'attack', label: 'Атака', min: 0.001, max: 0.3, step: 0.001, default: 0.005, unit: 'с' },
      { key: 'release', label: 'Восстановление', min: 0.05, max: 1, step: 0.01, default: 0.25, unit: 'с' },
      { key: 'makeup', label: 'Компенсация', min: 0, max: 2, step: 0.05, default: 1.2, unit: 'x' },
    ],
    build: ({ ctx, input, output }, p) => {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = p.threshold;
      comp.ratio.value = p.ratio;
      comp.attack.value = p.attack;
      comp.release.value = p.release;
      comp.knee.value = 8;
      const makeup = ctx.createGain();
      makeup.gain.value = p.makeup;
      input.connect(comp);
      comp.connect(makeup);
      makeup.connect(output);
      return () => { comp.disconnect(); makeup.disconnect(); };
    },
  },
  {
    id: 'widener',
    name: 'Stereo Widener',
    params: [
      { key: 'width', label: 'Ширина', min: 0, max: 2, step: 0.05, default: 1.4, unit: 'x' },
      { key: 'haas', label: 'Haas-задержка', min: 0, max: 0.03, step: 0.001, default: 0.012, unit: 'с' },
    ],
    build: ({ ctx, input, output }, p) => {
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const midGain = ctx.createGain();
      midGain.gain.value = 0.8;
      const sideGain = ctx.createGain();
      sideGain.gain.value = p.width;
      const haasDelay = ctx.createDelay(0.05);
      haasDelay.delayTime.value = p.haas;
      input.connect(midGain);
      input.connect(haasDelay);
      input.connect(splitter);
      splitter.connect(merger, 0, 0);
      splitter.connect(merger, 1, 1);
      haasDelay.connect(sideGain);
      sideGain.connect(merger, 0, 0);
      sideGain.connect(merger, 0, 1);
      midGain.connect(output);
      merger.connect(output);
      return () => {
        splitter.disconnect(); merger.disconnect(); midGain.disconnect(); sideGain.disconnect(); haasDelay.disconnect();
      };
    },
  },
  {
    id: 'limiter',
    name: 'Master Limiter',
    params: [
      { key: 'ceiling', label: 'Потолок', min: -12, max: 0, step: 0.1, default: -0.5, unit: 'дБ' },
      { key: 'release', label: 'Восстановление', min: 0.01, max: 0.5, step: 0.01, default: 0.1, unit: 'с' },
    ],
    build: ({ ctx, input, output }, p) => {
      const preGain = ctx.createGain();
      preGain.gain.value = 1.4;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = Math.max(-30, p.ceiling - 1);
      comp.ratio.value = 20;
      comp.attack.value = 0.001;
      comp.release.value = p.release;
      comp.knee.value = 0;
      const postGain = ctx.createGain();
      postGain.gain.value = Math.pow(10, p.ceiling / 20) * 1.4;
      input.connect(preGain);
      preGain.connect(comp);
      comp.connect(postGain);
      postGain.connect(output);
      return () => { preGain.disconnect(); comp.disconnect(); postGain.disconnect(); };
    },
  },
  {
    id: 'bitcrusher',
    name: 'Bitcrusher',
    params: [
      { key: 'bits', label: 'Биты', min: 2, max: 16, step: 1, default: 8 },
      { key: 'reduction', label: 'Передискретизация', min: 1, max: 16, step: 1, default: 3, unit: 'x' },
      { key: 'mix', label: 'Микс', min: 0, max: 1, step: 0.01, default: 1 },
    ],
    build: ({ ctx, input, output }, p) => {
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      dry.gain.value = 1 - p.mix;
      wet.gain.value = p.mix;
      input.connect(dry);
      dry.connect(output);
      const crusher = ctx.createWaveShaper();
      crusher.curve = makeCrushCurve(p.bits);
      const decim = ctx.createBiquadFilter();
      decim.type = 'lowpass';
      decim.frequency.value = Math.min(ctx.sampleRate / 2 / p.reduction, 18000);
      input.connect(decim);
      decim.connect(crusher);
      crusher.connect(wet);
      wet.connect(output);
      return () => { dry.disconnect(); wet.disconnect(); crusher.disconnect(); decim.disconnect(); };
    },
  },
  {
    id: 'flanger',
    name: 'Flanger',
    params: [
      { key: 'rate', label: 'Скорость', min: 0.05, max: 5, step: 0.05, default: 0.4, unit: 'Гц' },
      { key: 'depth', label: 'Глубина', min: 0, max: 1, step: 0.01, default: 0.5 },
      { key: 'feedback', label: 'Резонанс', min: 0, max: 0.9, step: 0.01, default: 0.5 },
      { key: 'mix', label: 'Микс', min: 0, max: 1, step: 0.01, default: 0.5 },
    ],
    build: ({ ctx, input, output }, p) => {
      const dry = ctx.createGain();
      dry.gain.value = 1 - p.mix * 0.5;
      input.connect(dry);
      dry.connect(output);
      const delay = ctx.createDelay(0.02);
      delay.delayTime.value = 0.005;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = p.rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = p.depth * 0.003;
      lfo.connect(lfoGain);
      lfoGain.connect(delay.delayTime);
      const fb = ctx.createGain();
      fb.gain.value = p.feedback;
      const wet = ctx.createGain();
      wet.gain.value = p.mix;
      input.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(output);
      lfo.start();
      return () => {
        try { lfo.stop(); } catch { /* already stopped */ }
        dry.disconnect(); delay.disconnect(); fb.disconnect(); wet.disconnect(); lfoGain.disconnect();
      };
    },
  },
  {
    id: 'tremolo',
    name: 'Tremolo',
    params: [
      { key: 'rate', label: 'Скорость', min: 0.1, max: 12, step: 0.1, default: 5, unit: 'Гц' },
      { key: 'depth', label: 'Глубина', min: 0, max: 1, step: 0.01, default: 0.5 },
      { key: 'shape', label: 'Форма', min: 0, max: 2, step: 1, default: 0 },
    ],
    build: ({ ctx, input, output }, p) => {
      const amp = ctx.createGain();
      amp.gain.value = 1 - p.depth * 0.5;
      const lfo = ctx.createOscillator();
      lfo.type = p.shape < 0.5 ? 'sine' : p.shape < 1.5 ? 'triangle' : 'square';
      lfo.frequency.value = p.rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = p.depth * 0.5;
      lfo.connect(lfoGain);
      lfoGain.connect(amp.gain);
      input.connect(amp);
      amp.connect(output);
      lfo.start();
      return () => {
        try { lfo.stop(); } catch { /* already stopped */ }
        amp.disconnect(); lfoGain.disconnect();
      };
    },
  },
];

// Build a full chain of enabled effects: input -> fx1 -> fx2 -> ... -> output
export function buildEffectChain(
  ctx: BaseAudioContext,
  input: AudioNode,
  output: AudioNode,
  states: EffectState[],
): () => void {
  const disposes: (() => void)[] = [];
  let prev: AudioNode = input;
  for (const state of states) {
    if (!state.enabled) continue;
    const def = EFFECT_DEFS.find((d) => d.id === state.id);
    if (!def) continue;
    const wetIn = ctx.createGain();
    const wetOut = ctx.createGain();
    prev.connect(wetIn);
    wetOut.connect(output);
    const safeParams = { ...defaultParams(def), ...state.params };
    try {
      disposes.push(def.build({ ctx, input: wetIn, output: wetOut }, safeParams));
      disposes.push(() => { wetIn.disconnect(); wetOut.disconnect(); });
      prev = wetOut;
    } catch {
      // If an effect fails to build, bypass it silently
      wetIn.connect(wetOut);
      prev = wetOut;
    }
  }
  return () => disposes.forEach((d) => d());
}

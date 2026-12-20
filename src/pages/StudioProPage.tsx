import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Play, Pause, Save, Upload, Plus, Trash2, Volume2, Disc3,
  Sliders, Download, Waves, ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, ListMusic,
} from 'lucide-react';
import { useLocale } from '@/context/LocaleContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import PublishBeatModal from '@/components/PublishBeatModal';
import {
  EFFECT_DEFS, defaultChain, type EffectState, type EffectId,
} from '@/lib/studio/effects';
import {
  SYNTH_PRESETS, type SynthPreset,
} from '@/lib/studio/synths';
import {
  loadSampleManifest, loadSampleBuffer, decodeSampleFor,
  type SampleManifest, type SampleManifestEntry,
} from '@/lib/studio/sampleLibrary';
import {
  makeDefaultProject, makeStep, presetById, TRACK_COLORS, MAX_BARS,
  resizeProjectBars, notesExistBeyondBar, serializeProject, deserializeProject,
  type StudioProject, type StudioTrack, type StudioStep, type TrackInstrument,
} from '@/lib/studio/engine';
import { renderProjectToWav, downloadBlob } from '@/lib/studio/exporter';
import { fetchTrendingBeats, type TrendingBeat } from '@/lib/trending';

const STEPS_PER_BAR = 16;
const BAR_PRESETS = [4, 8, 16, 32, 64, 128, 256];
// Beyond this the step grid becomes unusable in the browser (16k+ DOM cells per track);
// playback/render still work, but editing switches to a compact bar-strip view.
const GRID_EDIT_MAX_BARS = 32;

// Simple rotating knob control (drag vertically to change value)
function Knob({ value, min, max, step = 0.01, label, unit, onChange, size = 44 }: {
  value: number; min: number; max: number; step?: number; label: string; unit?: string;
  onChange: (v: number) => void; size?: number;
}) {
  const dragRef = useRef<{ y: number; v: number } | null>(null);
  const pct = (value - min) / (max - min);
  const angle = -135 + pct * 270;
  const display = max - min < 3 ? value.toFixed(2) : Math.round(value);
  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { y: e.clientY, v: value };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.y - e.clientY;
    const range = max - min;
    const next = dragRef.current.v + (dy / 150) * range;
    const snapped = Math.round(next / step) * step;
    onChange(Math.max(min, Math.min(max, snapped)));
  };
  const onPointerUp = () => { dragRef.current = null; };
  return (
    <div className="flex flex-col items-center gap-1 select-none">
      <div
        role="slider"
        aria-valuenow={value}
        aria-label={label}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => onChange((min + max) / 2)}
        className="rounded-full border border-theme-border bg-theme-surface2 cursor-ns-resize flex items-center justify-center touch-none"
        style={{ width: size, height: size }}
      >
        <div className="relative" style={{ width: size * 0.7, height: size * 0.7, transform: `rotate(${angle}deg)` }}>
          <div className="absolute left-1/2 top-0 w-0.5 h-1/2 -translate-x-1/2 bg-theme-primary rounded" />
          <div className="absolute inset-1 rounded-full bg-theme-surface border border-theme-border/50" />
        </div>
      </div>
      <span className="text-[9px] text-theme-muted text-center leading-tight">{label}</span>
      <span className="text-[9px] text-theme-text/80 font-mono">{display}{unit ? unit : ''}</span>
    </div>
  );
}

function SpectrumAnalyzer({ analyser, isPlaying }: { analyser: AnalyserNode | null; isPlaying: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!analyser || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;
    const bins = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(bins);
      const w = canvas.width, h = canvas.height;
      ctx2d.fillStyle = 'rgba(5, 8, 19, 0.9)';
      ctx2d.fillRect(0, 0, w, h);
      const bars = 48;
      const barW = w / bars;
      const style = getComputedStyle(document.documentElement);
      const color = style.getPropertyValue('--color-primary').trim() || '#4FACFE';
      ctx2d.fillStyle = color;
      for (let i = 0; i < bars; i++) {
        const idx = Math.floor((i / bars) ** 1.4 * bins.length * 0.7);
        const v = bins[idx] / 255;
        const bh = v * h * 0.9;
        ctx2d.globalAlpha = 0.35 + v * 0.65;
        ctx2d.fillRect(i * barW + 1, h - bh, barW - 2, bh);
      }
      ctx2d.globalAlpha = 1;
      if (!isPlaying) {
        ctx2d.fillStyle = 'rgba(5, 8, 19, 0.5)';
        ctx2d.fillRect(0, 0, w, h);
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [analyser, isPlaying]);
  return <canvas ref={canvasRef} width={480} height={72} className="w-full h-18 rounded-lg bg-theme-surface2/60 border border-theme-border" style={{ height: 72 }} />;
}

// Library browser with preview + assign to track
function SampleLibrary({ manifest, onAssign }: {
  manifest: SampleManifest | null;
  onAssign: (entry: SampleManifestEntry) => void;
}) {
  const { t } = useLocale();
  const [category, setCategory] = useState<string>('all');
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const ctxRef = useRef<AudioContext | null>(null);

  const categories = useMemo(() => {
    if (!manifest) return [];
    return ['all', ...Array.from(new Set(manifest.samples.map((s) => s.category)))];
  }, [manifest]);

  const filtered = useMemo(() => {
    if (!manifest) return [];
    let list = manifest.samples;
    if (category !== 'all') list = list.filter((s) => s.category === category);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((s) => s.name.toLowerCase().includes(q));
    }
    return list;
  }, [manifest, category, search]);

  const preview = async (entry: SampleManifestEntry) => {
    if (!ctxRef.current) ctxRef.current = new AudioContext();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') await ctx.resume();
    if (previewing === entry.file) {
      setPreviewing(null);
      return;
    }
    const buf = await loadSampleBuffer(ctx, entry.file);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.8;
    src.connect(g).connect(ctx.destination);
    src.start();
    src.onended = () => setPreviewing((p) => (p === entry.file ? null : p));
    setPreviewing(entry.file);
  };

  if (!manifest) {
    return <p className="text-theme-muted text-sm p-4">{t('Загрузка библиотеки...')}</p>;
  }

  return (
    <div className="space-y-3">
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('Поиск сэмпла...')}
        className="w-full px-3 py-2 bg-theme-surface2 border border-theme-border rounded-lg text-theme-text text-sm focus:outline-none focus:border-theme-primary"
      />
      <div className="flex flex-wrap gap-1.5">
        {categories.map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors border ${
              category === c
                ? 'bg-theme-primary text-white border-theme-primary'
                : 'text-theme-muted border-theme-border hover:text-theme-text'
            }`}
          >
            {c === 'all' ? t('Все') : c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-1">
        {filtered.map((s) => (
          <div key={s.file} className="flex items-center gap-1.5 p-2 rounded-lg bg-theme-surface2/60 border border-theme-border/50">
            <button
              onClick={() => void preview(s)}
              className={`p-1.5 rounded-lg shrink-0 transition-colors ${
                previewing === s.file ? 'bg-theme-primary text-white' : 'text-theme-primary hover:bg-theme-primary/10'
              }`}
              title={t('Предпрослушивание')}
            >
              {previewing === s.file ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-theme-text truncate">{s.name}</p>
              <p className="text-[9px] text-theme-muted truncate">{s.category}</p>
            </div>
            <button
              onClick={() => onAssign(s)}
              className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-theme-accent/20 text-theme-accent hover:bg-theme-accent/30 transition-colors shrink-0"
              title={t('Назначить на выбранную дорожку')}
            >
              {t('На дорожку')}
            </button>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-theme-muted">
        {manifest.samples.length} {t('сэмплов')} · {manifest.license} · {t('источник')}: {manifest.author}
      </p>
    </div>
  );
}

// Effects rack: chain editor for track or master
function EffectRack({ states, onChange, title }: {
  states: EffectState[];
  onChange: (next: EffectState[]) => void;
  title: string;
}) {
  const { t } = useLocale();
  const [openId, setOpenId] = useState<EffectId | null>(null);
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-theme-muted uppercase tracking-wider">{title}</p>
      {states.map((state, i) => {
        const def = EFFECT_DEFS.find((d) => d.id === state.id)!;
        const open = openId === state.id;
        return (
          <div key={state.id} className="rounded-lg border border-theme-border/60 bg-theme-surface2/40">
            <div className="flex items-center gap-2 p-2">
              <button
                onClick={() => onChange(states.map((s, j) => (j === i ? { ...s, enabled: !s.enabled } : s)))}
                className={`w-2.5 h-2.5 rounded-full shrink-0 transition-colors ${
                  state.enabled ? 'bg-theme-success shadow-[0_0_8px_var(--color-success)]' : 'bg-theme-border'
                }`}
                title={state.enabled ? t('Включено') : t('Bypass')}
              />
              <button
                onClick={() => setOpenId(open ? null : state.id)}
                className="flex-1 text-left text-xs font-medium text-theme-text hover:text-theme-primary transition-colors"
              >
                {def.name}
              </button>
            </div>
            {open && (
              <div className="px-3 pb-3 pt-1 flex flex-wrap gap-3 border-t border-theme-border/40">
                {def.params.map((param) => (
                  <Knob
                    key={param.key}
                    value={state.params[param.key] ?? param.default}
                    min={param.min}
                    max={param.max}
                    step={param.step}
                    label={param.label}
                    unit={param.unit}
                    onChange={(v) => onChange(states.map((s, j) => (j === i ? { ...s, params: { ...s.params, [param.key]: v } } : s)))}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Virtual keyboard
function VirtualKeyboard({ octave, onNote }: { octave: number; onNote: (midi: number) => void }) {
  const whites = [0, 2, 4, 5, 7, 9, 11];
  const blacks: Record<number, number> = { 0: 1, 1: 3, 3: 6, 4: 8, 5: 10 };
  const base = octave * 12 + 60;
  return (
    <div className="flex gap-0.5 relative h-24">
      {whites.map((semi, i) => (
        <button
          key={semi}
          onPointerDown={() => onNote(base + semi)}
          className="flex-1 bg-theme-surface2 border border-theme-border rounded-b-lg hover:bg-theme-surface transition-colors relative"
        >
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] text-theme-muted">
            {['C', 'D', 'E', 'F', 'G', 'A', 'B'][i]}{octave}
          </span>
        </button>
      ))}
      {Object.entries(blacks).map(([wi, semi]) => (
        <button
          key={semi}
          onPointerDown={() => onNote(base + semi)}
          className="absolute top-0 w-[8%] h-3/5 bg-theme-bg border border-theme-border rounded-b-lg hover:bg-theme-surface2 z-10"
          style={{ left: `${(Number(wi) + 1) * (100 / 7) - 4}%` }}
        />
      ))}
    </div>
  );
}

// Sequencer grid with zoom + windowed rendering (only visible bars are in the DOM)
function SequencerGrid({ project, currentStep, selectedTrackId, zoom, onSelectTrack, onToggleStep, onSetVelocity }: {
  project: StudioProject;
  currentStep: number;
  selectedTrackId: string | null;
  zoom: number;
  onSelectTrack: (id: string) => void;
  onToggleStep: (trackId: string, stepIndex: number) => void;
  onSetVelocity: (trackId: string, stepIndex: number, velocity: number) => void;
}) {
  const { t } = useLocale();
  const totalSteps = project.stepsPerBar * project.bars;
  const cellW = Math.max(12, Math.round(32 * zoom));
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [viewW, setViewW] = useState(1200);
  const [scrollLeft, setScrollLeft] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setScrollLeft(el.scrollLeft);
    const onResize = () => setViewW(el.clientWidth);
    onResize();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Window of steps currently visible (with overscan), so huge projects stay light
  const first = Math.max(0, Math.floor(scrollLeft / (cellW + 4)) - 16);
  const last = Math.min(totalSteps, Math.ceil((scrollLeft + viewW) / (cellW + 4)) + 16);
  const labelW = 152;

  return (
    <div ref={scrollRef} className="overflow-x-auto overscroll-x-contain">
      <div className="space-y-1 relative" style={{ width: labelW + totalSteps * (cellW + 4) }}>
        <div className="flex gap-1 mb-1" style={{ paddingLeft: labelW }}>
          {Array.from({ length: Math.min(totalSteps, last) }, (_, i) => i >= first).map((_, idx) => {
            const i = first + idx;
            return (
              <div key={i} className={`shrink-0 rounded text-center text-[9px] leading-5 font-semibold ${
                currentStep === i ? 'bg-theme-primary text-white' : i % 4 === 0 ? 'text-theme-text/60 bg-theme-surface2/50' : 'text-theme-muted/40'
              }`} style={{ width: cellW, height: 20 }}>
                {i % project.stepsPerBar === 0 ? `${i / project.stepsPerBar + 1}` : i % 4 === 0 ? '·' : ''}
              </div>
            );
          })}
        </div>
        {project.tracks.map((track) => (
          <div key={track.id} className="flex items-center gap-1">
            <button
              onClick={() => onSelectTrack(track.id)}
              className={`sticky left-0 z-10 shrink-0 flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors bg-theme-surface ${
                selectedTrackId === track.id ? 'ring-1 ring-theme-primary/60 bg-theme-primary/15' : 'hover:bg-theme-surface2'
              }`}
              style={{ width: labelW - 8 }}
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: track.color }} />
              <span className="text-xs text-theme-text truncate flex-1">{track.name}</span>
              {track.muted && <Volume2 className="w-3 h-3 text-theme-muted" />}
            </button>
            {track.steps.slice(first, last).map((step, idx) => {
              const si = first + idx;
              const velocity = step.velocity ?? 1;
              const alpha = step.on ? Math.max(0.35, velocity) : 0;
              return (
                <button
                  key={si}
                  onClick={(e) => {
                    onToggleStep(track.id, si);
                    // Shift+click sets velocity lower/higher
                    if (e.shiftKey) onSetVelocity(track.id, si, velocity > 0.6 ? 0.4 : 1);
                  }}
                  className={`shrink-0 rounded-md border transition-all ${
                    currentStep === si ? 'ring-1 ring-theme-primary/50' : ''
                  } ${si % 4 === 0 ? 'border-theme-border' : 'border-theme-border/40'}`}
                  style={{
                    width: cellW,
                    height: Math.max(20, Math.round(32 * Math.min(1, zoom + 0.4))),
                    background: step.on ? hexAlpha(track.color, alpha) : 'rgba(255,255,255,0.03)',
                    borderColor: step.on ? track.color : undefined,
                    marginRight: si % project.stepsPerBar === project.stepsPerBar - 1 ? 4 : 0,
                  }}
                  title={`${track.name} — шаг ${si + 1}${step.on ? ` (vel ${Math.round(velocity * 100)})` : ''}`}
                />
              );
            })}
          </div>
        ))}
        {project.tracks.length === 0 && (
          <p className="text-sm text-theme-muted py-8 text-center">{t('Добавьте дорожки кнопкой ниже')}</p>
        )}
      </div>
    </div>
  );
}

function hexAlpha(hex: string, alpha: number): string {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function StudioProPage({ isActive = true }: { isActive?: boolean }) {
  const { t } = useLocale();
  const { profile, isGuest } = useAuth();
  const [project, setProject] = useState<StudioProject>(() => makeDefaultProject());
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [manifest, setManifest] = useState<SampleManifest | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showMasterRack, setShowMasterRack] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [keyboardOctave, setKeyboardOctave] = useState(4);
  const [zoom, setZoom] = useState(1);
  const [panelOpen, setPanelOpen] = useState(true);
  const [barsInput, setBarsInput] = useState('');
  const [confirmTrim, setConfirmTrim] = useState<number | null>(null);
  const [feed, setFeed] = useState<TrendingBeat[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedPlayingId, setFeedPlayingId] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const feedAudioRef = useRef<HTMLAudioElement | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const intervalRef = useRef<number | null>(null);
  const stepRef = useRef(0);
  const projectRef = useRef(project);
  const stopNodesRef = useRef<(() => void) | null>(null);

  useEffect(() => { projectRef.current = project; }, [project]);

  useEffect(() => {
    loadSampleManifest().then(setManifest).catch((err) => setLibraryError(err.message));
  }, []);

  const getCtx = useCallback(() => {
    if (!ctxRef.current) {
      ctxRef.current = new AudioContext();
      const analyser = ctxRef.current.createAnalyser();
      analyser.fftSize = 2048;
      analyser.connect(ctxRef.current.destination);
      analyserRef.current = analyser;
    }
    return ctxRef.current;
  }, []);

  const stop = useCallback(() => {
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
    stopNodesRef.current?.();
    stopNodesRef.current = null;
    setIsPlaying(false);
    setCurrentStep(-1);
    stepRef.current = 0;
  }, []);

  const play = useCallback(async () => {
    const ctx = getCtx();
    if (ctx.state === 'suspended') await ctx.resume();
    const proj = projectRef.current;
    const stepDur = 60 / proj.bpm / 4;
    stepRef.current = 0;
    setIsPlaying(true);

    // Realtime scheduling loop: schedule 1 step ahead every tick
    let nextStepTime = ctx.currentTime + 0.05;
    const tick = () => {
      const p = projectRef.current;
      const sd = 60 / p.bpm / 4;
      const now = ctx.currentTime;
      while (nextStepTime < now + 0.12) {
        const stepIdx = stepRef.current;
        const totalSteps = p.stepsPerBar * p.bars;
        const swingOffset = stepIdx % 2 === 1 ? p.swing * sd * 0.5 : 0;
        const at = nextStepTime + swingOffset;
        const anySolo = p.tracks.some((tr) => tr.solo);
        p.tracks.forEach((track) => {
          if (track.muted || (anySolo && !track.solo)) return;
          const step = track.steps[stepIdx];
          if (!step?.on) return;
          const velocity = Math.max(0.05, step.velocity ?? 1);
          if (track.instrument.kind === 'sample') {
            void decodeSampleFor(ctx, track.instrument.file).then((buf) => {
              const src = ctx.createBufferSource();
              src.buffer = buf;
              src.playbackRate.value = step.midi ? Math.pow(2, (step.midi - 60) / 12) : 1;
              const g = ctx.createGain();
              g.gain.value = velocity * track.volume;
              const pan = ctx.createStereoPanner();
              pan.pan.value = track.pan;
              src.connect(g).connect(pan).connect(analyserRef.current ?? ctx.destination);
              src.start(at);
            }).catch(() => undefined);
          } else {
            const preset = presetById(track.instrument.presetId);
            void import('@/lib/studio/synths').then(({ playSynthNote }) => {
              const g = ctx.createGain();
              g.gain.value = track.volume;
              const pan = ctx.createStereoPanner();
              pan.pan.value = track.pan;
              g.connect(pan).connect(analyserRef.current ?? ctx.destination);
              playSynthNote(ctx, g, preset, step.midi ?? 60, at, sd * 2, velocity);
            }).catch(() => undefined);
          }
        });
        setCurrentStep(stepIdx);
        stepRef.current = (stepIdx + 1) % totalSteps;
        nextStepTime += sd;
      }
    };
    tick();
    intervalRef.current = window.setInterval(tick, 25);
  }, [getCtx]);

  useEffect(() => () => stop(), [stop]);

  // Keyboard shortcut: space toggles playback
  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target as HTMLElement)?.tagName?.match(/INPUT|TEXTAREA/)) {
        e.preventDefault();
        if (isPlaying) stop(); else void play();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, isPlaying, play, stop]);

  // Live preview of a single note on the virtual keyboard
  const previewNote = useCallback((midi: number) => {
    const ctx = getCtx();
    if (ctx.state === 'suspended') void ctx.resume();
    const track = project.tracks.find((tr) => tr.id === selectedTrackId);
    const presetId = track?.instrument.kind === 'synth' ? track.instrument.presetId : 'x1-lead';
    void import('@/lib/studio/synths').then(({ playSynthNote }) => {
      const g = ctx.createGain();
      g.gain.value = 0.5;
      g.connect(analyserRef.current ?? ctx.destination);
      playSynthNote(ctx, g, presetById(presetId), midi, ctx.currentTime, 0.35, 0.8);
    }).catch(() => undefined);
  }, [getCtx, project.tracks, selectedTrackId]);

  const addTrack = useCallback((instrument: TrackInstrument, name: string) => {
    setProject((prev) => {
      if (prev.tracks.length >= 16) return prev;
      const totalSteps = prev.stepsPerBar * prev.bars;
      const track: StudioTrack = {
        id: crypto.randomUUID(),
        name,
        color: TRACK_COLORS[prev.tracks.length % TRACK_COLORS.length],
        instrument,
        steps: Array.from({ length: totalSteps }, () => makeStep(false)),
        volume: 0.8,
        pan: 0,
        muted: false,
        solo: false,
        effects: defaultChain(),
      };
      setSelectedTrackId(track.id);
      return { ...prev, tracks: [...prev.tracks, track] };
    });
  }, []);

  const updateTrack = useCallback((id: string, patch: Partial<StudioTrack>) => {
    setProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => (tr.id === id ? { ...tr, ...patch } : tr)),
    }));
  }, []);

  const removeTrack = useCallback((id: string) => {
    setProject((prev) => ({ ...prev, tracks: prev.tracks.filter((tr) => tr.id !== id) }));
    setSelectedTrackId((s) => (s === id ? null : s));
  }, []);

  const toggleStep = useCallback((trackId: string, si: number) => {
    setProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => {
        if (tr.id !== trackId) return tr;
        const steps = [...tr.steps];
        const cur = steps[si];
        steps[si] = { ...cur, on: !cur.on };
        return { ...tr, steps };
      }),
    }));
  }, []);

  const setVelocity = useCallback((trackId: string, si: number, velocity: number) => {
    setProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => {
        if (tr.id !== trackId) return tr;
        const steps = [...tr.steps];
        steps[si] = { ...steps[si], velocity };
        return { ...tr, steps };
      }),
    }));
  }, []);

  const clearPattern = useCallback(() => {
    setProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => ({ ...tr, steps: tr.steps.map(() => makeStep(false)) })),
    }));
  }, []);

  // Bars change: keeps all notes; warns before trimming material beyond the new end
  const applyBars = useCallback((next: number) => {
    stop();
    setProject((prev) => {
      const target = Math.max(1, Math.min(MAX_BARS, Math.round(next)));
      if (target < prev.bars && notesExistBeyondBar(prev, target)) {
        setConfirmTrim(target);
        return prev;
      }
      return resizeProjectBars(prev, target);
    });
  }, [stop]);

  const confirmApplyBars = useCallback(() => {
    if (confirmTrim == null) return;
    setProject((prev) => resizeProjectBars(prev, confirmTrim));
    setConfirmTrim(null);
  }, [confirmTrim]);

  // Genre presets (hand-crafted patterns, no AI)
  const applyGenrePattern = useCallback((genre: string) => {
    setProject((prev) => {
      const total = prev.stepsPerBar * prev.bars;
      const fill = (pat: (number | null)[]): StudioStep[] => {
        const steps = Array.from({ length: total }, () => makeStep(false));
        pat.forEach((v, i) => {
          if (i < total && v !== null) steps[i] = { on: true, velocity: v === 2 ? 0.45 : 1 };
        });
        return steps;
      };
      const ensure = (name: string, instrument: TrackInstrument, pat: (number | null)[], color: string) => {
        const found = prev.tracks.find((tr) => tr.name === name);
        if (found) return prev.tracks.map((tr) => (tr.id === found.id ? { ...tr, steps: fill(pat) } : tr));
        return [
          ...prev.tracks,
          {
            id: crypto.randomUUID(), name, color, instrument,
            steps: fill(pat), volume: 0.8, pan: 0, muted: false, solo: false, effects: defaultChain(),
          },
        ];
      };
      const T = (presetId: string): TrackInstrument => ({ kind: 'synth', presetId });
      const S = (file: string): TrackInstrument => ({ kind: 'sample', file });
      let tracks = prev.tracks;
      if (genre === 'Трэп') {
        tracks = ensure('Кик', S('kick_trappy_01.wav'), [1, null, null, null, null, null, 1, null, 1, null, null, null, null, null, null, null], TRACK_COLORS[0]);
        tracks = ensure('Снейр', S('snare_trappy_01.wav'), [null, null, null, null, 1, null, null, null, null, null, null, null, 1, null, null, null], TRACK_COLORS[1]);
        tracks = ensure('Хэт', S('hat_closed_01.wav'), [2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1], TRACK_COLORS[2]);
        tracks = ensure('808', T('sub808-classic'), [1, null, null, null, null, null, null, null, 1, null, null, null, null, null, null, null], TRACK_COLORS[3]);
      } else if (genre === 'Хаус') {
        tracks = ensure('Кик', S('kick_house_01.wav'), [1, null, null, null, 1, null, null, null, 1, null, null, null, 1, null, null, null], TRACK_COLORS[0]);
        tracks = ensure('Хэт', S('hat_open_01.wav'), [null, null, 1, null, null, null, 1, null, null, null, 1, null, null, null, 1, null], TRACK_COLORS[2]);
        tracks = ensure('Клэп', S('clap_house_01.wav'), [null, null, null, null, 1, null, null, null, null, null, null, null, 1, null, null, null], TRACK_COLORS[4]);
        tracks = ensure('Бас', T('x1-bass'), [1, null, null, null, 1, null, null, null, 1, null, null, null, 1, null, null, null], TRACK_COLORS[3]);
      } else if (genre === 'Техно') {
        tracks = ensure('Кик', S('kick_techno_01.wav'), [1, null, null, null, 1, null, null, null, 1, null, null, null, 1, null, null, null], TRACK_COLORS[0]);
        tracks = ensure('Хэт', S('hat_closed_02.wav'), [1, null, 1, null, 1, null, 1, null, 1, null, 1, null, 1, null, 1, null], TRACK_COLORS[2]);
        tracks = ensure('Клэп', S('clap_tight_01.wav'), [null, null, null, null, 1, null, null, null, null, null, null, null, 1, null, null, null], TRACK_COLORS[4]);
      } else if (genre === 'Хип-Хоп') {
        tracks = ensure('Кик', S('kick_hiphop_01.wav'), [1, null, null, null, 1, null, null, null, 1, null, null, null, 1, null, null, null], TRACK_COLORS[0]);
        tracks = ensure('Снейр', S('snare_acoustic_01.wav'), [null, null, null, null, 1, null, null, null, null, null, null, null, 1, null, null, null], TRACK_COLORS[1]);
        tracks = ensure('Хэт', S('hat_closed_03.wav'), [2, null, 1, null, 2, null, 1, null, 2, null, 1, null, 2, null, 1, null], TRACK_COLORS[2]);
      } else if (genre === 'Драм-н-Бейс') {
        tracks = ensure('Кик', S('kick_punch_01.wav'), [1, null, null, null, null, 1, null, null, 1, null, null, 1, null, null, 1, null], TRACK_COLORS[0]);
        tracks = ensure('Снейр', S('snare_tight_01.wav'), [null, null, null, null, 1, null, null, null, null, null, null, null, 1, null, null, null], TRACK_COLORS[1]);
        tracks = ensure('Хэт', S('hat_closed_04.wav'), [1, null, 1, 1, null, 1, 1, null, 1, 1, null, 1, 1, null, 1, 1], TRACK_COLORS[2]);
      } else if (genre === 'Фонк') {
        tracks = ensure('Кик', S('kick_phonk_01.wav'), [1, null, null, 1, 1, null, null, 1, 1, null, 1, null, 1, null, null, 1], TRACK_COLORS[0]);
        tracks = ensure('Ковбелл', S('cowbell_01.wav'), [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], TRACK_COLORS[5]);
        tracks = ensure('808', T('sub808-dist'), [1, null, null, null, null, null, null, null, 1, null, null, null, null, null, null, null], TRACK_COLORS[3]);
      }
      return { ...prev, tracks, name: prev.name };
    });
  }, []);

  const saveProject = useCallback(async () => {
    if (!profile) return;
    const payload = serializeProject(project);
    if (isGuest) {
      try {
        const local = JSON.parse(localStorage.getItem('studio_pro_projects') || '[]');
        local.unshift({ id: crypto.randomUUID(), name: payload.name, data: payload });
        localStorage.setItem('studio_pro_projects', JSON.stringify(local.slice(0, 20)));
        setSaveStatus(t('Гостевой режим — сохранено локально'));
      } catch { setSaveStatus(t('Ошибка при сохранении')); }
      setTimeout(() => setSaveStatus(null), 3000);
      return;
    }
    try {
      const { error } = await supabase.from('projects').insert({
        user_id: profile.id,
        name: payload.name,
        data: { studioPro: payload },
        genre: 'Studio Pro',
        bpm: payload.bpm,
      });
      if (error) throw error;
      setSaveStatus(t('Проект сохранён'));
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err) {
      setSaveStatus(t('Ошибка:') + ' ' + (err instanceof Error ? err.message : t('не удалось сохранить')));
      setTimeout(() => setSaveStatus(null), 3500);
    }
  }, [isGuest, profile, project, t]);

  // Built-in feed: load trending beats so they play right inside the studio
  const loadFeed = useCallback(async () => {
    setFeedLoading(true);
    try {
      setFeed(await fetchTrendingBeats());
      setFeedError(null);
    } catch {
      setFeedError(t('Не удалось загрузить ленту'));
    } finally {
      setFeedLoading(false);
    }
  }, [t]);

  useEffect(() => { void loadFeed(); }, [loadFeed]);

  useEffect(() => () => feedAudioRef.current?.pause(), []);

  const toggleFeedPlay = useCallback((beat: TrendingBeat) => {
    if (feedPlayingId === beat.beat_id) {
      feedAudioRef.current?.pause();
      feedAudioRef.current = null;
      setFeedPlayingId(null);
      return;
    }
    feedAudioRef.current?.pause();
    feedAudioRef.current = null;
    if (!beat.audio_url) {
      setFeedError(t('Этот бит без аудиофайла и не может быть воспроизведён'));
      setTimeout(() => setFeedError(null), 4000);
      return;
    }
    const audio = new Audio(beat.audio_url);
    audio.onended = () => setFeedPlayingId(null);
    audio.onerror = () => {
      setFeedPlayingId(null);
      setFeedError(t('Не удалось загрузить аудио этого трека'));
      setTimeout(() => setFeedError(null), 4000);
    };
    feedAudioRef.current = audio;
    setFeedPlayingId(beat.beat_id);
    audio.play().catch(() => {
      setFeedPlayingId(null);
      setFeedError(t('Не удалось воспроизвести аудио этого трека'));
      setTimeout(() => setFeedError(null), 4000);
    });
  }, [feedPlayingId, t]);

  const deleteLatestBeat = useCallback(async () => {
    if (!profile || isGuest) return;
    const { data: latest } = await supabase
      .from('beats')
      .select('id')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(1);
    const beatId = latest?.[0]?.id;
    if (!beatId) return;
    if (!confirm(t('Удалить последний опубликованный бит? Лайки и комментарии будут удалены вместе с ним.'))) return;
    const { data, error } = await supabase.rpc('delete_beat', { p_beat_id: beatId });
    if (!error && data?.ok) {
      setSaveStatus(t('Последний бит удалён'));
      void loadFeed();
    } else {
      setSaveStatus(t('Не удалось удалить бит'));
    }
    setTimeout(() => setSaveStatus(null), 3000);
  }, [profile, isGuest, t, loadFeed]);

  const exportWav = useCallback(async () => {
    setExporting(true);
    try {
      const blob = await renderProjectToWav(project);
      downloadBlob(blob, `${project.name || 'studio-project'}.wav`);
      setSaveStatus(t('WAV сохранён'));
    } catch (err) {
      setSaveStatus(t('Ошибка экспорта:') + ' ' + (err instanceof Error ? err.message : ''));
    } finally {
      setExporting(false);
      setTimeout(() => setSaveStatus(null), 3500);
    }
  }, [project, t]);

  const selectedTrack = project.tracks.find((tr) => tr.id === selectedTrackId) ?? null;

  return (
    <div className="music-workspace studio-pro-page max-w-7xl mx-auto space-y-3 text-[13px]">
      {/* Header + transport (compact) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-theme-text flex items-center gap-2">
            <Disc3 className="w-5 h-5 text-theme-primary" />
            Soundscape Studio Pro
          </h1>
          <p className="text-theme-muted text-xs mt-0.5">
            {t('Профессиональная студия: сэмплы, синтезаторы, DSP-эффекты, экспорт WAV')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            value={project.name}
            onChange={(e) => setProject((p) => ({ ...p, name: e.target.value }))}
            className="px-2 py-1.5 bg-theme-surface2 border border-theme-border rounded-lg text-theme-text text-xs focus:outline-none focus:border-theme-primary w-32"
            placeholder={t('Название проекта')}
          />
          <button
            onClick={() => { if (isPlaying) stop(); else void play(); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              isPlaying ? 'bg-theme-danger text-white' : 'bg-theme-success text-white hover:opacity-90'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? t('Стоп') : t('Играть')}
          </button>
          <button
            onClick={() => void exportWav()}
            disabled={exporting}
            className="px-3 py-1.5 bg-theme-accent text-white rounded-lg text-xs font-medium hover:opacity-90 transition-opacity flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> {exporting ? t('Экспорт...') : 'WAV'}
          </button>
          <button
            onClick={() => void saveProject()}
            className="px-3 py-1.5 bg-theme-primary text-white rounded-lg text-xs font-medium hover:bg-theme-primary-hover transition-colors flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" /> {t('Сохранить')}
          </button>
          <button
            onClick={() => setShowPublishModal(true)}
            className="px-3 py-1.5 bg-gradient-to-r from-theme-accent to-theme-primary text-white rounded-lg text-xs font-medium hover:shadow-lg transition-all flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" /> {t('В ленту')}
          </button>
        </div>
      </div>

      {saveStatus && <p className="text-xs text-theme-primary">{saveStatus}</p>}
      {libraryError && <p className="text-xs text-theme-danger">{libraryError}</p>}

      {/* Spectrum (compact) */}
      <SpectrumAnalyzer analyser={analyserRef.current} isPlaying={isPlaying} />

      {/* Transport row */}
      <div className="glass-surface bg-theme-surface/60 border border-theme-border rounded-xl p-2.5 flex flex-wrap items-center gap-3">
        <Knob size={34} label="BPM" value={project.bpm} min={60} max={200} step={1} onChange={(v) => setProject((p) => ({ ...p, bpm: Math.round(v) }))} />
        <Knob size={34} label="Swing" value={project.swing} min={0} max={1} step={0.05} onChange={(v) => setProject((p) => ({ ...p, swing: v }))} />
        <Knob size={34} label="Мастер" value={project.masterVolume} min={0} max={1} step={0.05} onChange={(v) => setProject((p) => ({ ...p, masterVolume: v }))} />
        <div className="flex items-center gap-1">
          <span className="text-[10px] text-theme-muted">{t('Такты')}</span>
          <button
            onClick={() => applyBars(project.bars - 1)}
            className="w-6 h-6 rounded-md bg-theme-surface2 border border-theme-border text-theme-text hover:border-theme-primary transition-colors"
            title={t('Минус такт')}
          >
            −
          </button>
          <span className="w-10 text-center text-xs font-mono text-theme-text">{project.bars}</span>
          <button
            onClick={() => applyBars(project.bars + 1)}
            className="w-6 h-6 rounded-md bg-theme-surface2 border border-theme-border text-theme-text hover:border-theme-primary transition-colors"
            title={t('Плюс такт')}
          >
            +
          </button>
          <input
            value={barsInput}
            onChange={(e) => setBarsInput(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter' && barsInput) { applyBars(Number(barsInput)); setBarsInput(''); } }}
            placeholder="128"
            className="w-14 px-1.5 py-1 bg-theme-surface2 border border-theme-border rounded-md text-theme-text text-[11px] focus:outline-none focus:border-theme-primary"
          />
          {BAR_PRESETS.map((b) => (
            <button
              key={b}
              onClick={() => applyBars(b)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors ${
                project.bars === b ? 'bg-theme-primary text-white' : 'bg-theme-surface2 border border-theme-border text-theme-muted hover:text-theme-text'
              }`}
            >
              {b}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[10px] text-theme-muted">{t('Масштаб')}</span>
          {[0.5, 0.75, 1, 1.5].map((z) => (
            <button
              key={z}
              onClick={() => setZoom(z)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors ${
                zoom === z ? 'bg-theme-primary text-white' : 'bg-theme-surface2 border border-theme-border text-theme-muted hover:text-theme-text'
              }`}
            >
              {Math.round(z * 100)}%
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {['Хип-Хоп', 'Трэп', 'Хаус', 'Техно', 'Драм-н-Бейс', 'Фонк'].map((g) => (
            <button
              key={g}
              onClick={() => applyGenrePattern(g)}
              className="px-2 py-1 rounded-md text-[11px] font-medium bg-theme-surface2 border border-theme-border text-theme-text hover:border-theme-primary hover:text-theme-primary transition-colors"
            >
              {g}
            </button>
          ))}
          <button
            onClick={clearPattern}
            className="px-2 py-1 rounded-md text-[11px] font-medium bg-theme-surface2 border border-theme-border text-theme-muted hover:text-theme-danger transition-colors"
          >
            {t('Очистить')}
          </button>
        </div>
        <button
          onClick={() => setShowMasterRack((v) => !v)}
          className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
            showMasterRack ? 'bg-theme-primary text-white' : 'bg-theme-surface2 border border-theme-border text-theme-text hover:border-theme-primary'
          }`}
        >
          <Sliders className="w-3 h-3" /> Мастер-эффекты
        </button>
      </div>

      {confirmTrim != null && (
        <div className="rounded-xl border border-theme-warning/40 bg-theme-warning/10 p-3 flex flex-wrap items-center gap-3">
          <p className="text-xs text-theme-text flex-1 min-w-48">
            {t('В тактах после границы ') + confirmTrim + t(' есть ноты — при уменьшении они будут удалены.')}
          </p>
          <button onClick={confirmApplyBars} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-theme-danger text-white">
            {t('Удалить и уменьшить')}
          </button>
          <button onClick={() => setConfirmTrim(null)} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-theme-surface2 border border-theme-border text-theme-text">
            {t('Отмена')}
          </button>
        </div>
      )}

      {showMasterRack && (
        <div className="glass-surface bg-theme-surface/60 border border-theme-border rounded-xl p-3">
          <MasterRack project={project} onChange={(masterEffects) => setProject((p) => ({ ...p, masterEffects }))} />
        </div>
      )}

      {/* Sequencer + collapsible side panel */}
      <div className={`grid grid-cols-1 ${panelOpen ? 'xl:grid-cols-[1fr_300px]' : 'xl:grid-cols-[1fr]'} gap-3`}>
        <div className="glass-surface bg-theme-surface/60 border border-theme-border rounded-xl p-3 space-y-2 min-w-0">
          <SequencerGrid
            project={project}
            currentStep={currentStep}
            selectedTrackId={selectedTrackId}
            zoom={zoom}
            onSelectTrack={setSelectedTrackId}
            onToggleStep={toggleStep}
            onSetVelocity={setVelocity}
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => addTrack({ kind: 'synth', presetId: 'x1-bass' }, 'Synth ' + (project.tracks.length + 1))}
              className="px-2.5 py-1 rounded-md text-[11px] bg-theme-surface2 border border-theme-border text-theme-text hover:border-theme-primary transition-colors flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> {t('Синт')}
            </button>
            <button
              onClick={() => setShowLibrary((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-[11px] flex items-center gap-1 transition-colors border ${
                showLibrary ? 'bg-theme-primary text-white border-theme-primary' : 'bg-theme-surface2 border-theme-border text-theme-text hover:border-theme-primary'
              }`}
            >
              <Waves className="w-3 h-3" /> {t('Библиотека сэмплов')}
            </button>
          </div>

          {showLibrary && (
            <div className="rounded-lg border border-theme-border bg-theme-surface2/30 p-2">
              <SampleLibrary
                manifest={manifest}
                onAssign={(entry) => {
                  const target = selectedTrack ?? null;
                  if (target) {
                    updateTrack(target.id, { instrument: { kind: 'sample', file: entry.file }, name: entry.name });
                  } else {
                    addTrack({ kind: 'sample', file: entry.file }, entry.name);
                  }
                }}
              />
            </div>
          )}
        </div>

        {/* Side panel: collapsible */}
        {panelOpen ? (
          <div className="glass-surface bg-theme-surface/60 border border-theme-border rounded-xl p-3 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-theme-muted uppercase tracking-wider">{t('Настройки дорожки')}</p>
              <button
                onClick={() => setPanelOpen(false)}
                className="p-1 text-theme-muted hover:text-theme-text rounded-md hover:bg-theme-surface2 transition-colors"
                title={t('Свернуть панель')}
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            </div>
            {selectedTrack ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <input
                  value={selectedTrack.name}
                  onChange={(e) => updateTrack(selectedTrack.id, { name: e.target.value })}
                  className="flex-1 px-2 py-1.5 bg-theme-surface2 border border-theme-border rounded-lg text-theme-text text-sm focus:outline-none focus:border-theme-primary"
                />
                <button
                  onClick={() => removeTrack(selectedTrack.id)}
                  className="p-1.5 text-theme-muted hover:text-theme-danger rounded-lg transition-colors"
                  title={t('Удалить дорожку')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="flex gap-3">
                <Knob label="Громкость" value={selectedTrack.volume} min={0} max={1} step={0.05} onChange={(v) => updateTrack(selectedTrack.id, { volume: v })} />
                <Knob label="Панорама" value={selectedTrack.pan} min={-1} max={1} step={0.05} onChange={(v) => updateTrack(selectedTrack.id, { pan: v })} />
                <div className="flex flex-col gap-1.5 justify-center">
                  <button
                    onClick={() => updateTrack(selectedTrack.id, { muted: !selectedTrack.muted })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      selectedTrack.muted ? 'bg-theme-danger text-white' : 'bg-theme-surface2 text-theme-text border border-theme-border'
                    }`}
                  >
                    M
                  </button>
                  <button
                    onClick={() => setProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) => (tr.id === selectedTrack.id ? { ...tr, solo: !tr.solo } : tr)),
                    }))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      selectedTrack.solo ? 'bg-theme-warning text-white' : 'bg-theme-surface2 text-theme-text border border-theme-border'
                    }`}
                  >
                    S
                  </button>
                </div>
              </div>

              {/* Instrument picker */}
              <div>
                <p className="text-xs font-semibold text-theme-muted uppercase tracking-wider mb-1.5">{t('Инструмент')}</p>
                <select
                  value={selectedTrack.instrument.kind === 'synth' ? selectedTrack.instrument.presetId : 'sample:' + selectedTrack.instrument.file}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.startsWith('sample:')) {
                      updateTrack(selectedTrack.id, { instrument: { kind: 'sample', file: v.slice(7) } });
                    } else {
                      const preset = presetById(v);
                      updateTrack(selectedTrack.id, { instrument: { kind: 'synth', presetId: v }, name: preset.name });
                    }
                  }}
                  className="w-full px-2 py-1.5 bg-theme-surface2 border border-theme-border rounded-lg text-theme-text text-xs focus:outline-none focus:border-theme-primary"
                >
                  <optgroup label={t('Сэмплы')}>
                    {manifest?.samples.slice(0, 40).map((s) => (
                      <option key={s.file} value={`sample:${s.file}`}>{s.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label={t('Синтезаторы')}>
                    {SYNTH_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <EffectRack
                states={selectedTrack.effects}
                onChange={(effects) => updateTrack(selectedTrack.id, { effects })}
                title={t('Цепочка эффектов дорожки')}
              />

              <div>
                <p className="text-xs font-semibold text-theme-muted uppercase tracking-wider mb-1.5">{t('Клавиатура (запись в шаг)')}</p>
                <VirtualKeyboard octave={keyboardOctave} onNote={(midi) => {
                  previewNote(midi);
                  // Write to current step of selected melodic track
                  const stepIdx = Math.max(0, currentStep >= 0 ? currentStep : 0);
                  setProject((p) => ({
                    ...p,
                    tracks: p.tracks.map((tr) => {
                      if (tr.id !== selectedTrack.id) return tr;
                      const steps = [...tr.steps];
                      steps[stepIdx] = { on: true, velocity: 0.9, midi };
                      return { ...tr, steps };
                    }),
                  }));
                }} />
                <div className="flex items-center gap-2 mt-2">
                  <button onClick={() => setKeyboardOctave((o) => Math.max(1, o - 1))} className="px-2 py-1 text-xs bg-theme-surface2 border border-theme-border rounded text-theme-text">{t('Октава -')}</button>
                  <span className="text-xs text-theme-muted">{t('Октава')} {keyboardOctave}</span>
                  <button onClick={() => setKeyboardOctave((o) => Math.min(6, o + 1))} className="px-2 py-1 text-xs bg-theme-surface2 border border-theme-border rounded text-theme-text">{t('Октава +')}</button>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-theme-muted">{t('Выберите дорожку, чтобы настроить инструмент, эффекты и панораму')}</p>
          )}
          </div>
        ) : (
          <button
            onClick={() => setPanelOpen(true)}
            className="glass-surface bg-theme-surface/60 border border-theme-border rounded-xl p-2 self-start flex xl:flex-col items-center gap-1 text-theme-muted hover:text-theme-text transition-colors"
            title={t('Развернуть панель')}
          >
            <PanelRightOpen className="w-4 h-4" />
            <span className="text-[10px] hidden xl:block">{t('Панель')}</span>
          </button>
        )}
      </div>

      {/* Built-in beat feed */}
      <div className="glass-surface bg-theme-surface/60 border border-theme-border rounded-xl p-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="text-xs font-semibold text-theme-muted uppercase tracking-wider flex items-center gap-1.5">
            <ListMusic className="w-3.5 h-3.5 text-theme-primary" /> {t('Лента битов')}
          </h2>
          <button
            onClick={() => void deleteLatestBeat()}
            disabled={!profile || isGuest}
            className="px-2 py-1 rounded-md text-[10px] font-medium bg-theme-surface2 border border-theme-border text-theme-danger hover:border-theme-danger transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title={t('Удалить свой последний опубликованный бит')}
          >
            {t('Удалить последний бит')}
          </button>
        </div>
        {feedError && <p className="text-xs text-theme-danger mb-2" role="alert">{feedError}</p>}
        {feedLoading ? (
          <p className="text-xs text-theme-muted py-4 text-center">{t('Загрузка ленты...')}</p>
        ) : feed.length === 0 ? (
          <p className="text-xs text-theme-muted py-4 text-center">{t('Лента пуста')}</p>
        ) : (
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {feed.slice(0, 30).map((b) => (
              <div key={b.beat_id} className="flex items-center gap-2 p-2 rounded-lg bg-theme-surface2/60 border border-theme-border/50">
                <button
                  onClick={() => toggleFeedPlay(b)}
                  className={`p-1.5 rounded-md shrink-0 transition-colors ${
                    feedPlayingId === b.beat_id ? 'bg-theme-danger text-white' : 'text-theme-primary hover:bg-theme-primary/10'
                  }`}
                  title={t('Прослушать')}
                >
                  {feedPlayingId === b.beat_id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-theme-text truncate">{b.title}</p>
                  <p className="text-[10px] text-theme-muted">{b.bpm} BPM</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showPublishModal && (
        <PublishBeatModal
          onClose={() => setShowPublishModal(false)}
          onPublished={() => setShowPublishModal(false)}
          onRenderAudio={() => renderProjectToWav(project)}
          composerData={{
            tracks: project.tracks.map((tr) => ({
              name: tr.name,
              type: tr.instrument.kind === 'synth' ? tr.instrument.presetId : tr.instrument.file,
              steps: tr.steps.map((s) => (s.on ? (s.midi ?? true) : false)),
              volume: tr.volume,
              muted: tr.muted,
              color: tr.color,
              reverb: 0, delay: 0, filter: 0, pitch: 0, distortion: 0, bitcrush: 0,
              compressor: 0, eqLow: 0, eqMid: 0, eqHigh: 0, pan: tr.pan,
              offset: 0, length: 1, finePitch: 0,
            })),
            bpm: project.bpm,
            bars: project.bars,
            genre: 'Studio Pro',
            projectName: project.name,
          }}
        />
      )}
    </div>
  );
}

// Master effects rack (separate component for clarity)
function MasterRack({ project, onChange }: { project: StudioProject; onChange: (fx: EffectState[]) => void }) {
  const states = project.masterEffects.length > 0 ? project.masterEffects : defaultChain();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <EffectRack states={states} onChange={onChange} title="Мастер-цепочка (15 DSP)" />
    </div>
  );
}

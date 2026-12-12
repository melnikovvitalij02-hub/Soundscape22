export type SampleCategory =
  | 'Kick'
  | 'Snare'
  | 'Clap'
  | 'Closed Hat'
  | 'Open Hat'
  | '808 / Sub Bass'
  | 'Percussion'
  | 'Cowbell'
  | 'Crash / Cymbal'
  | 'Riser'
  | 'Downlifter'
  | 'Impact'
  | 'Vinyl / Club FX'
  | 'Drum Loops';

export type SampleManifestEntry = {
  file: string;
  name: string;
  category: SampleCategory;
  source: string;
  author: string;
  license: string;
};

export type SampleManifest = {
  library: string;
  version: string;
  license: string;
  author: string;
  sample_rate: number;
  samples: SampleManifestEntry[];
};

export const SAMPLES_BASE = '/samples';
export const SAMPLE_MANIFEST_URL = `${SAMPLES_BASE}/manifest.json`;

const manifestCache: { promise?: Promise<SampleManifest> } = {};

export function loadSampleManifest(): Promise<SampleManifest> {
  if (!manifestCache.promise) {
    manifestCache.promise = fetch(SAMPLE_MANIFEST_URL).then(async (res) => {
      if (!res.ok) throw new Error(`Не удалось загрузить библиотеку сэмплов (${res.status})`);
      return (await res.json()) as SampleManifest;
    }).catch((err) => {
      manifestCache.promise = undefined;
      throw err;
    });
  }
  return manifestCache.promise;
}

const buffersByContext = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>();

export function loadSampleBuffer(ctx: BaseAudioContext, file: string): Promise<AudioBuffer> {
  let cache = buffersByContext.get(ctx);
  if (!cache) {
    cache = new Map();
    buffersByContext.set(ctx, cache);
  }
  const cached = cache.get(file);
  if (cached) return cached;
  const pending = fetch(`${SAMPLES_BASE}/${file}`)
    .then((res) => {
      if (!res.ok) throw new Error(`Сэмпл недоступен (${res.status})`);
      return res.arrayBuffer();
    })
    .then((bytes) => ctx.decodeAudioData(bytes));
  cache.set(file, pending);
  pending.catch(() => cache?.delete(file));
  return pending;
}

export function getCachedSampleBuffer(ctx: BaseAudioContext, file: string): AudioBuffer | null {
  const pending = buffersByContext.get(ctx)?.get(file);
  if (!pending) return null;
  let resolved: AudioBuffer | null = null;
  pending.then((b) => { resolved = b; }, () => undefined);
  return resolved;
}

// Decode into a fresh AudioBuffer for offline rendering contexts
export async function decodeSampleFor(ctx: BaseAudioContext, file: string): Promise<AudioBuffer> {
  const res = await fetch(`${SAMPLES_BASE}/${file}`);
  if (!res.ok) throw new Error(`Сэмпл недоступен (${res.status})`);
  return ctx.decodeAudioData(await res.arrayBuffer());
}

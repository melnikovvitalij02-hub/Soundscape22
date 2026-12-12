// Offline rendering of a studio project to WAV (no clicks, soft-limited output).

import type { StudioProject } from './engine';

const MAX_AMP = 0.98;

function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch));
  const data = new Uint8Array(dataSize);
  const dv = new DataView(data.buffer);
  let offset = 0;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      let s = channels[ch][i];
      s = Math.max(-1, Math.min(1, s));
      dv.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      offset += 2;
    }
  }
  return new Blob([header, data], { type: 'audio/wav' });
}

export async function renderProjectToWav(project: StudioProject): Promise<Blob> {
  const sampleRate = 44100;
  const stepDur = 60 / project.bpm / 4;
  const totalSteps = project.stepsPerBar * project.bars;
  // Extra tail so reverb/delay releases fade out instead of clipping
  const tailSec = 1.5;
  const duration = totalSteps * stepDur + tailSec;
  const { default: constructor } = { default: OfflineAudioContext };
  const ctx = new constructor(2, Math.ceil(duration * sampleRate), sampleRate);

  // Render all tracks through the engine's scheduling
  const { renderProject } = await import('./engine');
  const buffer = await renderProject(ctx, project);
  return audioBufferToWav(buffer);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

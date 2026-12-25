import { Buffer } from 'node:buffer';
import { z } from 'zod';
import type { LabJson } from './contracts.ts';

// Public Dictate and Dubbing use or-IN, whereas the core model APIs use od-IN.
const practiceCodes = new Set(['en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'or-IN', 'pa-IN', 'ta-IN', 'te-IN', 'as-IN']);
export function mediaLanguage(language: string): string {
  const mapped = language === 'od-IN' ? 'or-IN' : language;
  if (!practiceCodes.has(mapped)) throw new Error('Choose a supported explicit speech language.');
  return mapped;
}

/**
 * Read a short 16 kHz, mono, 16-bit PCM WAV and reconstruct it without filename,
 * optional metadata or trailing data. This is not a voice/speaker detector.
 */
export function canonicalPracticeWav(clip: Uint8Array, maxSeconds: number, minSeconds = 0): Uint8Array<ArrayBuffer> {
  const invalid = () => new Error('Use a nonempty, bounded 16 kHz mono 16-bit PCM WAV.');
  if (!(clip instanceof Uint8Array) || !Number.isInteger(maxSeconds) || maxSeconds < 1 || maxSeconds > 30 ||
      minSeconds < 0 || minSeconds > maxSeconds || clip.byteLength < 44 || clip.byteLength > maxSeconds * 32_000 + 32_768) throw invalid();
  const wav = Buffer.from(clip);
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE' ||
      wav.readUInt32LE(4) !== wav.length - 8) throw invalid();
  let pcm: Buffer | undefined;
  let formatFound = false;
  let pos = 12;
  while (pos + 8 <= wav.length) {
    const tag = wav.toString('ascii', pos, pos + 4);
    const len = wav.readUInt32LE(pos + 4);
    const start = pos + 8;
    if (len > wav.length - start || start + len + (len % 2) > wav.length) throw invalid();
    if (tag === 'fmt ') {
      if (formatFound || len < 16 || wav.readUInt16LE(start) !== 1 || wav.readUInt16LE(start + 2) !== 1 ||
          wav.readUInt32LE(start + 4) !== 16_000 || wav.readUInt32LE(start + 8) !== 32_000 ||
          wav.readUInt16LE(start + 12) !== 2 || wav.readUInt16LE(start + 14) !== 16) throw invalid();
      formatFound = true;
    } else if (tag === 'data') {
      if (pcm || len < 2 || len % 2 || len > maxSeconds * 32_000 || len < minSeconds * 32_000) throw invalid();
      pcm = wav.subarray(start, start + len);
    }
    pos = start + len + (len % 2);
  }
  if (!formatFound || !pcm || pos !== wav.length) throw invalid();
  if (!pcm.some(byte => byte !== 0)) throw new Error('The recording contains only digital silence.');
  const clean = Buffer.alloc(44 + pcm.length);
  clean.write('RIFF', 0); clean.writeUInt32LE(clean.length - 8, 4); clean.write('WAVEfmt ', 8);
  clean.writeUInt32LE(16, 16); clean.writeUInt16LE(1, 20); clean.writeUInt16LE(1, 22);
  clean.writeUInt32LE(16_000, 24); clean.writeUInt32LE(32_000, 28);
  clean.writeUInt16LE(2, 32); clean.writeUInt16LE(16, 34);
  clean.write('data', 36); clean.writeUInt32LE(pcm.length, 40); pcm.copy(clean, 44);
  return new Uint8Array(clean);
}

const dictateResponse = z.object({
  request_id: z.string().min(1).max(200),
  model: z.literal('dictate-v1-2026-11-04'),
  language_code: z.string().nullable(),
  transcript: z.string().max(4000),
  text: z.string().max(4000),
  degraded: z.string().max(100).nullable(),
  corrections: z.array(z.object({})).max(1000),
  usage: z.object({}),
});

export type DictateInput = { consent: boolean; clip: Uint8Array; language: string };
export type DictateResult = {
  rawTranscript: string;
  editedDraft: string;
  finishing: 'finished' | 'raw-fallback';
  languageCode: string;
  model: string;
  correctionCount: number;
  reviewRequired: true;
};

/**
 * Transcribe a learner's short clarification question for manual review.
 * Neither model output represents verified source evidence or approval.
 */
export async function dictateClip(request: LabJson, input: DictateInput): Promise<DictateResult> {
  if (input.consent !== true) throw new Error('Explicit consent is required to send this recording.');
  const language = mediaLanguage(input.language);
  const wav = canonicalPracticeWav(input.clip, 30);
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'learner-question.wav');
  form.append('language_code', language);
  form.append('mode', 'transcribe');
  form.append('model', 'dictate-v1-2026-11-04');
  form.append('style', JSON.stringify({ preset: 'clean' }));
  const result = dictateResponse.safeParse(await request({
    path: '/v2/dictate', method: 'POST', body: form, maxResponseBytes: 96_000,
  }));
  if (!result.success) throw new Error('Dictate returned an unexpected response.');
  const value = result.data;
  if (!value.transcript.trim() || value.language_code === null || !value.text.trim()) {
    throw new Error('Dictate did not return a spoken question.');
  }
  if (value.language_code !== language) throw new Error('Dictate returned a different language than requested.');
  if (value.degraded !== null && value.text !== value.transcript) throw new Error('Dictate returned inconsistent fallback text.');
  return {
    rawTranscript: value.transcript, editedDraft: value.text,
    finishing: value.degraded === null ? 'finished' : 'raw-fallback',
    languageCode: input.language, model: value.model, correctionCount: value.corrections.length, reviewRequired: true,
  };
}

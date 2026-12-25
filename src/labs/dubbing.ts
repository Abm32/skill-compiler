import { Buffer } from 'node:buffer';
import { z } from 'zod';
import type { LabJson } from './contracts.ts';
import { canonicalPracticeWav, mediaLanguage } from './dictate.ts';

const signedOrigin = 'https://api.sarvam.ai';
const AUDIO_MAX = 10 * 1024 * 1024;
const SRT_MAX = 256 * 1024;
const jobId = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/u);
const exportType = z.enum(['audio_vocals', 'srt']);
const startStatus = z.object({ status: z.literal('success'), data: z.object({
  job_id: jobId, status: z.enum(['processing', 'queued', 'in_progress', 'completed']),
}) });
const created = z.object({ status: z.literal('success'), data: z.object({
  job_id: jobId, upload_url: z.string().max(4096), voice_cloning: z.literal(false),
  processing_started: z.literal(false), expires_in_hours: z.number().positive(),
}) });
const progressResponse = z.object({ status: z.literal('success'), data: z.object({
  job_id: jobId, status: z.enum(['not_started', 'queued', 'in_progress', 'completed', 'partial_failure', 'failed', 'deleted']),
  progress: z.number().min(0).max(100),
}) });
const outputResponse = z.object({ status: z.literal('success'), data: z.object({
  exports: z.array(z.object({
    id: z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/u),
    target_language: z.string().max(20),
    export_type: z.string().max(40),
    status: z.enum(['queued', 'pending', 'not_started', 'in_progress', 'completed', 'failed', 'cancelled']),
    is_stale: z.boolean(),
    download_url: z.string().max(4096).nullish(),
  })).max(100),
}) });

export type SignedMediaTransfer = {
  upload: (url: string, wav: Uint8Array<ArrayBuffer>) => Promise<void>;
  download: (url: string, maxBytes: number) => Promise<Uint8Array>;
};

function signedUrl(raw: string, expectedPath?: string): string {
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error('Provider returned an invalid signed media URL.'); }
  // Fail closed against the exact host and paths in the documented REST examples.
  const validPath = /^\/dubbing\/(?:uploads\/[\w-]+|exports\/[\w-]+\/[a-z]{2}-IN\/(?:audio_vocals|srt))$/u.test(parsed.pathname);
  if (parsed.origin !== signedOrigin || parsed.username || parsed.password || parsed.hash ||
      !parsed.search || !validPath || (expectedPath && expectedPath !== parsed.pathname)) {
    throw new Error('Provider returned an unexpected signed media endpoint.');
  }
  return parsed.href;
}

/** Do not reuse authenticated LabJson for signed storage operations. */
export function createSignedMediaTransfer(fetcher: typeof fetch = fetch): SignedMediaTransfer {
  return {
    async upload(raw, wav) {
      const url = signedUrl(raw);
      if (!new URL(url).pathname.startsWith('/dubbing/uploads/')) throw new Error('Unexpected upload path.');
      try {
        const response = await fetcher(url, {
          method: 'PUT', body: wav, headers: { 'Content-Type': 'audio/wav', 'x-ms-blob-type': 'BlockBlob' },
          credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30_000),
        });
        await response.body?.cancel();
        if (!response.ok) throw new Error('Media upload failed.');
      } catch { throw new Error('Dubbing media upload failed; the signed link may have expired.'); }
    },
    async download(raw, maxBytes) {
      const url = signedUrl(raw);
      if (!new URL(url).pathname.startsWith('/dubbing/exports/')) throw new Error('Unexpected download path.');
      if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > AUDIO_MAX) throw new Error('Invalid download byte limit.');
      try {
        const response = await fetcher(url, {
          method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok || !response.body) throw new Error('Media download failed.');
        const reader = response.body.getReader();
        const declared = response.headers.get('content-length');
        if (declared !== null && (!/^\d+$/u.test(declared) || Number(declared) > maxBytes)) {
          await reader.cancel(); throw new Error('Download exceeds byte limit.');
        }
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) { await reader.cancel(); throw new Error('Download exceeds byte limit.'); }
          chunks.push(value);
        }
        if (total === 0) throw new Error('Empty download.');
        return new Uint8Array(Buffer.concat(chunks, total));
      } catch { throw new Error('Dubbing media download failed or exceeded the byte limit.'); }
    },
  };
}

export type DubbingInput = {
  consent: boolean;
  /** Caller must attest that this is original synthetic speech with one narrator; WAV cannot establish identity. */
  syntheticSingleSpeaker: boolean;
  clip: Uint8Array;
  sourceLanguage: string;
  targetLanguage: string;
};
export type PracticeDub = { jobId: string; targetLanguage: string; };
export type DubbingProgress = { status: z.infer<typeof progressResponse>['data']['status']; progress: number };
export type DubbingOutput = PracticeDub & {
  status: 'completed';
  audio: Uint8Array;
  subtitles: string;
  reviewRequired: true;
};

/** Explicit one-job start. Use caller-owned state, not a public arbitrary-job proxy. */
export async function startPracticeDub(request: LabJson, transfer: SignedMediaTransfer, input: DubbingInput): Promise<PracticeDub> {
  if (input.consent !== true || input.syntheticSingleSpeaker !== true) {
    throw new Error('Explicit consent and a single synthetic narrator are required for dubbing.');
  }
  const source = mediaLanguage(input.sourceLanguage);
  const target = mediaLanguage(input.targetLanguage);
  if (source === target) throw new Error('Choose a different target language for dubbing.');
  const wav = canonicalPracticeWav(input.clip, 20, 1);
  const prepared = created.safeParse(await request({
    path: '/dubbing/jobs', method: 'POST', body: {
      src_lang: source, target_langs: [target], export_options: ['audio_vocals', 'srt'],
      voice_cloning: false, voice_id: 'ishita', num_speakers: 1,
      pace_preset: 'slow', editor_flow: false, job_name: 'synthetic-practice',
    }, maxResponseBytes: 24_000,
  }));
  if (!prepared.success) throw new Error('Dubbing returned an unexpected or potentially cloning-enabled job.');
  const data = prepared.data.data;
  const uploadUrl = signedUrl(data.upload_url, '/dubbing/uploads/' + data.job_id);
  try { await transfer.upload(uploadUrl, wav); }
  catch { throw new Error('Signed dubbing upload failed; no new job was started.'); }
  const started = startStatus.safeParse(await request({
    path: '/dubbing/jobs/' + data.job_id + '/start', method: 'POST', maxResponseBytes: 24_000,
  }));
  if (!started.success || started.data.data.job_id !== data.job_id) throw new Error('Unexpected dubbing start response; do not automatically create another job.');
  return { jobId: data.job_id, targetLanguage: target };
}

function checkedJob(job: PracticeDub) {
  if (!jobId.safeParse(job.jobId).success) throw new Error('Invalid dubbing job ID.');
  return mediaLanguage(job.targetLanguage);
}

/** Returns sanitized progress, never URLs or arbitrary provider error strings. */
export async function readPracticeDubProgress(request: LabJson, job: PracticeDub): Promise<DubbingProgress> {
  checkedJob(job);
  const response = progressResponse.safeParse(await request({
    path: '/dubbing/jobs/' + job.jobId + '/live-status', method: 'GET', maxResponseBytes: 24_000,
  }));
  if (!response.success || response.data.data.job_id !== job.jobId) throw new Error('Unexpected dubbing progress response.');
  return { status: response.data.data.status, progress: response.data.data.progress };
}

function validateExportWav(bytes: Uint8Array) {
  // Output can be a different PCM sample rate/width than the 16 kHz source.
  if (bytes.length < 44 || bytes.length > AUDIO_MAX) throw new Error('Invalid dubbed WAV export.');
  const b = Buffer.from(bytes);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE' || b.readUInt32LE(4) !== b.length - 8)
    throw new Error('Invalid dubbed WAV export.');
  let hasFormat = false, hasData = false, pos = 12;
  while (pos + 8 <= b.length) {
    const tag = b.toString('ascii', pos, pos + 4), size = b.readUInt32LE(pos + 4), start = pos + 8;
    if (start + size + (size % 2) > b.length) throw new Error('Invalid dubbed WAV export.');
    if (tag === 'fmt ' && size >= 16 && b.readUInt16LE(start) === 1) hasFormat = true;
    if (tag === 'data' && size > 0 && b.subarray(start, start + size).some(v => v !== 0)) hasData = true;
    pos = start + size + (size % 2);
  }
  if (!hasFormat || !hasData || pos !== b.length) throw new Error('Invalid or silent dubbed WAV export.');
}
function decodeSrt(bytes: Uint8Array): string {
  if (!bytes.length || bytes.length > SRT_MAX) throw new Error('Invalid or oversized subtitle export.');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('Subtitle export is not valid UTF-8.'); }
  // Require real timestamped content, not HTML/JSON or a zero-length subtitle.
  if (text.includes('\0') || !/^\d{2}:\d{2}:\d{2},\d{3}\s+-->\s+\d{2}:\d{2}:\d{2},\d{3}\s*\r?\n[^\r\n]*\S[^\r\n]*$/mu.test(text)) {
    throw new Error('Subtitle export did not contain a usable timestamped cue.');
  }
  return text;
}

/** Poll only after completed pipeline; no stale or incomplete export is exposed. Null = still rendering. */
export async function readPracticeDubOutputs(request: LabJson, transfer: SignedMediaTransfer, job: PracticeDub): Promise<DubbingOutput | null> {
  const target = checkedJob(job);
  const progress = await readPracticeDubProgress(request, job);
  if (['partial_failure', 'failed', 'deleted'].includes(progress.status)) throw new Error('Dubbing job did not finish successfully.');
  if (progress.status !== 'completed') return null;
  const response = outputResponse.safeParse(await request({
    path: '/dubbing/jobs/' + job.jobId + '/export-status', method: 'GET', maxResponseBytes: 96_000,
  }));
  if (!response.success) throw new Error('Unexpected dubbing export response.');
  const wanted = exportType.options;
  const exports = response.data.data.exports;
  const urls: Record<string, string> = {};
  let pending = false;
  for (const type of wanted) {
    const matches = exports.filter(e => e.target_language === target && e.export_type === type);
    if (matches.length > 1) throw new Error('Dubbing returned duplicate export entries.');
    const item = matches[0];
    if (!item) { pending = true; continue; }
    if (item.status === 'failed' || item.status === 'cancelled' || item.is_stale) throw new Error('A dubbing export failed or is stale.');
    if (item.status !== 'completed') { pending = true; continue; }
    if (!item.download_url) throw new Error('Completed dubbing export omitted its download URL.');
    urls[type] = signedUrl(item.download_url, '/dubbing/exports/' + job.jobId + '/' + target + '/' + type);
  }
  if (pending) return null;
  let audio: Uint8Array, subtitleBytes: Uint8Array;
  try {
    audio = await transfer.download(urls.audio_vocals!, AUDIO_MAX);
    subtitleBytes = await transfer.download(urls.srt!, SRT_MAX);
  } catch { throw new Error('Unable to download the complete dubbing exports.'); }
  validateExportWav(audio);
  return { jobId: job.jobId, targetLanguage: target, status: 'completed', audio, subtitles: decodeSrt(subtitleBytes), reviewRequired: true };
}

/** Bounded wait, not a public endpoint. No automatic retries or repeated create. */
export async function dubPracticeClip(request: LabJson, transfer: SignedMediaTransfer, input: DubbingInput,
    options: { maxPolls?: number; wait?: () => Promise<void> } = {}): Promise<DubbingOutput> {
  const maxPolls = options.maxPolls ?? 16;
  if (!Number.isInteger(maxPolls) || maxPolls < 1 || maxPolls > 40) throw new Error('Invalid dubbing poll budget.');
  const wait = options.wait ?? (() => new Promise<void>(resolve => setTimeout(resolve, 15_000)));
  const job = await startPracticeDub(request, transfer, input);
  for (let i = 0; i < maxPolls; i++) {
    const output = await readPracticeDubOutputs(request, transfer, job);
    if (output) return output;
    if (i + 1 < maxPolls) await wait();
  }
  throw new Error('Dubbing wait budget elapsed; check the existing job in Studio instead of starting another.');
}

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import type { LabJson } from '../src/labs/contracts.ts';
import {
  createSignedMediaTransfer, dubPracticeClip, readPracticeDubOutputs, startPracticeDub,
  type DubbingInput, type SignedMediaTransfer,
} from '../src/labs/dubbing.ts';

const jobId = 'dub_example';
const origin = 'https://api.sarvam.ai';
const upload = origin + '/dubbing/uploads/' + jobId + '?sig=hidden';
const audioUrl = origin + '/dubbing/exports/' + jobId + '/or-IN/audio_vocals?sig=hidden';
const srtUrl = origin + '/dubbing/exports/' + jobId + '/or-IN/srt?sig=hidden';
const id = { jobId, targetLanguage: 'or-IN' };
function dummyWav(seconds = 1): Uint8Array<ArrayBuffer> {
  const size = seconds * 32_000;
  const wav = Buffer.alloc(44 + size);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(size, 40); wav.writeInt16LE(100, 44);
  return new Uint8Array(wav);
}
const input: DubbingInput = { consent: true, syntheticSingleSpeaker: true, clip: dummyWav(), sourceLanguage: 'en-IN', targetLanguage: 'od-IN' };
const createResult = (uploadUrl = upload) => ({ status: 'success', data: {
  job_id: jobId, upload_url: uploadUrl, voice_cloning: false, processing_started: false, expires_in_hours: 24,
} });
const startResult = { status: 'success', data: { job_id: jobId, status: 'processing' } };
const progressResult = (status: string) => ({ status: 'success', data: { job_id: jobId, status, progress: status === 'completed' ? 100 : 30 } });
const entries = [
  { id: 'audio_1', target_language: 'or-IN', export_type: 'audio_vocals', status: 'completed', is_stale: false, download_url: audioUrl },
  { id: 'srt_1', target_language: 'or-IN', export_type: 'srt', status: 'completed', is_stale: false, download_url: srtUrl },
];
const subtitles = '1\n00:00:00,000 --> 00:00:01,000\nଏହା ଅଭ୍ୟାସ।\n';
const exportResult = (items: object[] = entries) => ({ status: 'success', data: { exports: items } });
const unused: SignedMediaTransfer = {
  async upload() { throw new Error('unexpected upload'); }, async download() { throw new Error('unexpected download'); },
};

test('Dubbing starts one no-clone synthetic job, uploads, separately polls pipeline and outputs, returns local bytes only', async () => {
  const events: string[] = [];
  let progressPolls = 0, outputPolls = 0;
  const request: LabJson = async ({ path, method, body }) => {
    events.push((method ?? 'POST') + ' ' + path);
    if (path === '/dubbing/jobs') {
      assert.deepEqual(body, {
        src_lang: 'en-IN', target_langs: ['or-IN'], export_options: ['audio_vocals', 'srt'],
        voice_cloning: false, voice_id: 'ishita', num_speakers: 1, pace_preset: 'slow',
        editor_flow: false, job_name: 'synthetic-practice',
      });
      return createResult();
    }
    if (path.endsWith('/start')) return startResult;
    if (path.endsWith('/live-status')) return progressResult(++progressPolls === 1 ? 'in_progress' : 'completed');
    if (path.endsWith('/export-status')) return exportResult(++outputPolls === 1 ? entries.slice(0, 1) : entries);
    throw new Error('unexpected endpoint');
  };
  const transfer: SignedMediaTransfer = {
    async upload(url, wav) { assert.equal(url, upload); assert.deepEqual(wav, dummyWav()); events.push('upload'); },
    async download(url, maxBytes) {
      events.push('download');
      if (url === audioUrl) { assert.equal(maxBytes, 10 * 1024 * 1024); return dummyWav(); }
      assert.equal(url, srtUrl); assert.equal(maxBytes, 256 * 1024); return new TextEncoder().encode(subtitles);
    },
  };
  const result = await dubPracticeClip(request, transfer, input, { maxPolls: 3, wait: async () => {} });
  assert.equal(result.jobId, jobId);
  assert.equal(result.targetLanguage, 'or-IN');
  assert.equal(result.subtitles, subtitles);
  assert.equal(result.reviewRequired, true);
  assert.deepEqual(result.audio, dummyWav());
  assert.equal(events.filter(e => e === 'POST /dubbing/jobs').length, 1);
  assert.deepEqual(events.slice(0, 3), ['POST /dubbing/jobs', 'upload', 'POST /dubbing/jobs/' + jobId + '/start']);
  assert.equal(events.filter(e => e === 'download').length, 2);
  assert.doesNotMatch(JSON.stringify({ ...result, audio: undefined }), /sig=|https:\/\//);
});

test('Dubbing refuses consent, multi-speaker, same-language, undersized, invalid and long clips before network', async () => {
  let requests = 0;
  const request: LabJson = async () => { requests++; throw new Error('unexpected'); };
  for (const invalid of [
    { ...input, consent: false }, { ...input, syntheticSingleSpeaker: false },
    { ...input, targetLanguage: 'en-IN' }, { ...input, targetLanguage: 'bad' },
    { ...input, clip: dummyWav(0.5) }, { ...input, clip: dummyWav(21) },
    { ...input, clip: new Uint8Array(44) },
  ]) await assert.rejects(startPracticeDub(request, unused, invalid));
  assert.equal(requests, 0);
});

test('Dubbing rejects malicious cross-job signed upload URLs, cloning, and upload errors without start', async () => {
  const invalidUrls = ['https://evil.example/dubbing/uploads/' + jobId + '?sig=x',
    'http://api.sarvam.ai/dubbing/uploads/' + jobId + '?sig=x',
    'https://user@api.sarvam.ai/dubbing/uploads/' + jobId + '?sig=x',
    origin + '/dubbing/uploads/other?sig=x', origin + '/dubbing/uploads/' + jobId];
  let calledUpload = 0;
  const transfer: SignedMediaTransfer = { async upload() { calledUpload++; throw new Error('error containing secret'); }, download: unused.download };
  for (const url of invalidUrls) {
    await assert.rejects(startPracticeDub(async ({ path }) => { assert.equal(path, '/dubbing/jobs'); return createResult(url); }, transfer, input));
  }
  await assert.rejects(startPracticeDub(async () => ({ ...createResult(), data: { ...createResult().data, voice_cloning: true } }), transfer, input), /cloning/);
  let requests = 0;
  await assert.rejects(startPracticeDub(async ({ path }) => {
    requests++; assert.equal(path, '/dubbing/jobs'); return createResult();
  }, transfer, input), error => error instanceof Error && !error.message.includes('secret'));
  assert.equal(calledUpload, 1); assert.equal(requests, 1);
});

test('Dubbing output gate blocks stale, failed, mismatched, duplicate and signed URL injection; waits for pending', async () => {
  for (const bad of [
    [{ ...entries[0], is_stale: true }, entries[1]], [{ ...entries[0], status: 'failed' }, entries[1]],
    [entries[0], entries[0], entries[1]],
    [{ ...entries[0], download_url: 'https://evil.example/secret' }, entries[1]],
    [{ ...entries[0], download_url: audioUrl.replace(jobId, 'other') }, entries[1]],
    [{ ...entries[0], download_url: undefined }, entries[1]],
  ]) {
    await assert.rejects(readPracticeDubOutputs(async ({ path }) => path.endsWith('/live-status') ? progressResult('completed') : exportResult(bad), unused, id));
  }
  assert.equal(await readPracticeDubOutputs(async ({ path }) => path.endsWith('/live-status') ? progressResult('completed') : exportResult(entries.slice(0, 1)), unused, id), null);
  assert.equal(await readPracticeDubOutputs(async ({ path }) => { assert.ok(path.endsWith('/live-status')); return progressResult('queued'); }, unused, id), null);
  await assert.rejects(readPracticeDubOutputs(async () => progressResult('partial_failure'), unused, id), /not finish/);
  await assert.rejects(readPracticeDubOutputs(async () => ({ ...progressResult('completed'), data: { ...progressResult('completed').data, job_id: 'other' } }), unused, id), /Unexpected/);
});

test('Dubbing bounded polling never retries create or treats timeout as success', async () => {
  let creates = 0, polls = 0;
  const transfer: SignedMediaTransfer = { async upload() {}, download: unused.download };
  await assert.rejects(dubPracticeClip(async ({ path }) => {
    if (path === '/dubbing/jobs') { creates++; return createResult(); }
    if (path.endsWith('/start')) return startResult;
    if (path.endsWith('/live-status')) { polls++; return progressResult('in_progress'); }
    throw new Error('unexpected call');
  }, transfer, input, { maxPolls: 2, wait: async () => {} }), /budget elapsed/);
  assert.equal(creates, 1);
  assert.equal(polls, 2);
});

test('signed media transport uses no API key, blocks redirects and byte overruns, and omits signed URL errors', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async (_url, options) => {
    calls++;
    const headers = new Headers(options?.headers);
    assert.equal(headers.has('api-subscription-key'), false);
    assert.equal(headers.has('authorization'), false);
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal);
    if (options?.method === 'PUT') {
      assert.equal(headers.get('x-ms-blob-type'), 'BlockBlob');
      assert.equal(headers.get('Content-Type'), 'audio/wav');
      return new Response(null, { status: 201 });
    }
    assert.equal(options?.method, 'GET');
    return new Response(new Uint8Array([1,2,3]));
  };
  const transfer = createSignedMediaTransfer(fetcher);
  await transfer.upload(upload, dummyWav());
  assert.deepEqual(await transfer.download(audioUrl, 3), new Uint8Array([1,2,3]));
  await assert.rejects(transfer.download(audioUrl, 2), /byte limit/);
  await assert.rejects(transfer.download('https://example.org/private?sig=secret', 3), /unexpected/);
  assert.equal(calls, 3);
  const failing = createSignedMediaTransfer(async () => { throw new Error('https://api.sarvam.ai/sensitive?sig=secret'); });
  await assert.rejects(failing.download(audioUrl, 3), error => error instanceof Error && !error.message.includes('secret'));
});

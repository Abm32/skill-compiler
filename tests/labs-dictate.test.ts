import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import type { LabJson } from '../src/labs/contracts.ts';
import { canonicalPracticeWav, dictateClip } from '../src/labs/dictate.ts';
import { silentPcmFixture } from './fixtures/silent-pcm.ts';

// A nonzero dummy PCM signal, not recorded speech. Only used by mocks.
function sample(): Buffer {
  const wav = silentPcmFixture();
  wav.writeInt16LE(100, 44);
  return wav;
}
const valid = {
  request_id: 'synthetic-request', model: 'dictate-v1-2026-11-04', language_code: 'or-IN',
  transcript: 'ଏହା କଣ?', text: 'ଏହା କ’ଣ?', degraded: null, corrections: [], usage: {},
};

test('Dictate explicit consent, Odia adapter mapping, exact multipart body and separate review drafts', async () => {
  let calls = 0;
  const mock: LabJson = async ({ path, method, body, maxResponseBytes }) => {
    calls++;
    assert.equal(path, '/v2/dictate');
    assert.equal(method, 'POST');
    assert.equal(maxResponseBytes, 96_000);
    assert.ok(body instanceof FormData);
    assert.deepEqual([...body.keys()], ['file', 'language_code', 'mode', 'model', 'style']);
    const file = body.get('file');
    assert.ok(file instanceof Blob);
    assert.equal(file.type, 'audio/wav');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), sample());
    assert.equal(body.get('language_code'), 'or-IN');
    assert.equal(body.get('mode'), 'transcribe');
    assert.equal(body.get('model'), 'dictate-v1-2026-11-04');
    assert.deepEqual(JSON.parse(String(body.get('style'))), { preset: 'clean' });
    return valid;
  };
  const result = await dictateClip(mock, { consent: true, clip: sample(), language: 'od-IN' });
  assert.equal(calls, 1);
  assert.deepEqual(result, {
    rawTranscript: valid.transcript, editedDraft: valid.text, finishing: 'finished',
    languageCode: 'od-IN', model: valid.model, correctionCount: 0, reviewRequired: true,
  });
  assert.notEqual(result.rawTranscript, result.editedDraft);
});

test('Dictate fallback raw text never masquerades as finished and empty speech fails', async () => {
  const input = { consent: true, clip: sample(), language: 'od-IN' };
  const fallback = await dictateClip(async () => ({ ...valid, text: valid.transcript, degraded: 'timeout' }), input);
  assert.equal(fallback.finishing, 'raw-fallback');
  assert.equal(fallback.rawTranscript, fallback.editedDraft);
  for (const value of [{ ...valid, transcript: '', text: '', language_code: null }, { ...valid, text: ' ' },
    { ...valid, language_code: 'hi-IN' }, { ...valid, model: 'unknown' },
    { ...valid, degraded: 'timeout' }, { ...valid, transcript: 'x'.repeat(4001) }]) {
    await assert.rejects(dictateClip(async () => value, input));
  }
});

test('Dictate rejects absent consent, unsupported languages, malformed or silent WAV before request', async () => {
  let calls = 0;
  const mock: LabJson = async () => { calls++; throw new Error('unexpected call'); };
  const good = { consent: true, clip: sample(), language: 'ml-IN' };
  await assert.rejects(dictateClip(mock, { ...good, consent: false }), /consent/);
  await assert.rejects(dictateClip(mock, { ...good, language: 'xx-XX' }), /language/);
  await assert.rejects(dictateClip(mock, { ...good, clip: new Uint8Array(44) }), /WAV/);
  await assert.rejects(dictateClip(mock, { ...good, clip: silentPcmFixture() }), /silence/);
  const truncated = sample().subarray(0, sample().length - 1);
  await assert.rejects(dictateClip(mock, { ...good, clip: truncated }), /WAV/);
  assert.equal(calls, 0);
});

test('canonical audio strips optional WAV metadata and rejects duplicate data/forged lengths', () => {
  const raw = sample();
  const junk = Buffer.from('JUNK\x08\x00\x00\x00private!', 'latin1');
  const combined = Buffer.concat([raw.subarray(0, 36), junk, raw.subarray(36)]);
  combined.writeUInt32LE(combined.length - 8, 4);
  assert.deepEqual(Buffer.from(canonicalPracticeWav(combined, 30)), raw);
  const duplicate = Buffer.concat([raw, raw.subarray(36)]);
  duplicate.writeUInt32LE(duplicate.length - 8, 4);
  assert.throws(() => canonicalPracticeWav(duplicate, 30), /WAV/);
  const wrongRate = sample();
  wrongRate.writeUInt32LE(48000, 24);
  assert.throws(() => canonicalPracticeWav(wrongRate, 30), /WAV/);
  assert.throws(() => canonicalPracticeWav(new Uint8Array(1_000_000), 30), /WAV/);
});

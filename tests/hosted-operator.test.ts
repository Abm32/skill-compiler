import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { createHostedOperator, metered, upstash, type Store } from "../src/hosted-operator.ts";
import type { LocalProvider } from "../src/local-operator.ts";
import { OperatorError, Sarvam } from "../src/sarvam.ts";
import { paperParcelDraft } from "../src/fixture.ts";
import { createProject, editCue, exampleCorrection, exportRelease, publish, reviewDraft } from "../src/project.ts";
import { silentPcmFixture } from "./fixtures/silent-pcm.ts";

// Synthetic fixtures only. No test here reaches Sarvam or a real budget store.
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const site = "https://studio.example";
const sample = { consent: true, transcript: "Fold the paper.", sourceLanguage: "en-IN", targetLanguage: "en-IN" };
const caps = { total: 400, daily: 100, visitor: 25 };

function memoryStore() {
  const data = new Map<string, number>();
  const store: Store = async commands => commands.map(([command, key, amount]) => {
    const current = data.get(String(key)) ?? 0;
    if (command === "GET") return current;
    if (command === "EXPIRE") return 1;
    assert.ok(command === "INCRBY" || command === "DECRBY", "unexpected command " + command);
    assert.ok(Number.isSafeInteger(amount) && Number(amount) >= 0, "holds and refunds are whole and never negative");
    const next = current + (command === "INCRBY" ? 1 : -1) * Number(amount);
    data.set(String(key), next);
    return next;
  });
  const spent = (prefix: string) => [...data].filter(([key]) => key.startsWith(prefix)).reduce((sum, [, n]) => sum + n, 0);
  return { store, spent };
}

function studio(options: {
  spends?: number; fail?: Error; store?: false | ((memory: Store) => Store); caps?: typeof caps; now?: () => Date;
  provider?: false | ((spend: (milli: number) => void) => LocalProvider);
} = {}) {
  const memory = memoryStore();
  let calls = 0;
  const handle = createHostedOperator({
    store: options.store === false ? undefined : options.store?.(memory.store) ?? memory.store,
    provider: options.provider === false ? undefined : options.provider ?? (spend => {
      const run = async () => { calls++; spend(options.spends ?? 1_500); if (options.fail) throw options.fail; };
      return {
        draft: async () => { await run(); return { schemaVersion: 1, graph: paperParcelDraft() }; },
        speak: async () => { await run(); return Buffer.from("mock-audio"); },
      } satisfies LocalProvider;
    }),
    caps: options.caps ?? caps, now: options.now,
  });
  // A null header value removes that header from the request.
  const post = (body: unknown, operation = "compile", changes: Record<string, string | null> = {}) => {
    const headers = new Headers({ "content-type": "application/json", origin: site, host: "studio.example", "x-forwarded-for": "203.0.113.7" });
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) headers.delete(name);
      else headers.set(name, value);
    }
    return handle(new Request(site + "/api/operator/" + operation, {
      method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body),
    }), operation);
  };
  const status = (ip = "203.0.113.7") => handle(new Request(site + "/api/operator/status", { headers: { "x-forwarded-for": ip } }), "status")
    .then(response => response.json());
  return { post, status, calls: () => calls, spent: memory.spent };
}

const off = { available: true, configured: false, hosted: true, remaining: 0, compiles: 0 };

test("status reports availability without revealing configuration values", async () => {
  assert.deepEqual(await studio({ provider: false }).status(), off);
  assert.deepEqual(await studio({ store: false }).status(), off);
  // 25 visitor credits hold 20 spoken steps of 1.2 credits, or 2 compiles of 10.5.
  assert.deepEqual(await studio().status(), { available: true, configured: true, hosted: true, remaining: 20, compiles: 2 });
});

test("a consented compile returns an unreviewed draft and is charged only what the provider calls cost", async () => {
  const s = studio({ spends: 1_500 });
  const response = await s.post(sample);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const draft = await response.json();
  assert.equal(draft.schemaVersion, 1);
  assert.equal("review" in draft, false);
  assert.equal(s.calls(), 1);
  assert.equal(s.spent("sc:total"), 1_500);
  assert.equal(s.spent("sc:day:"), 1_500);
  assert.equal(s.spent("sc:ip:"), 1_500);
});

test("spoken guidance returns audio and is charged", async () => {
  const s = studio({ spends: 300 });
  const response = await s.post({ consent: true, release: {}, nodeId: "tuck" }, "speak");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "audio/wav");
  assert.equal(Buffer.from(await response.arrayBuffer()).toString(), "mock-audio");
  assert.equal(s.spent("sc:total"), 300);
});

test("requests that are cross-site, unconsented, malformed or oversized never reach the provider or the budget", async () => {
  const s = studio();
  assert.equal((await s.post(sample, "compile", { origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await s.post(sample, "compile", { origin: null })).status, 403);
  assert.equal((await s.post(sample, "compile", { origin: "null" })).status, 403);
  assert.equal((await s.post(sample, "compile", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await s.post(sample, "compile", { "content-type": "text/plain" })).status, 415);
  assert.equal((await s.post({ ...sample, consent: false })).status, 400);
  assert.equal((await s.post({ ...sample, extra: true })).status, 400);
  assert.equal((await s.post("{")).status, 400);
  assert.equal((await s.post({ ...sample, transcript: "x".repeat(1_700_000) })).status, 413);
  assert.equal((await s.post({ ...sample, transcript: "x".repeat(1_700_000) }, "compile", { "content-length": "20" })).status, 413, "a false length is not believed");
  assert.equal((await s.post(sample, "unknown")).status, 404);
  assert.equal((await s.post({ consent: true, release: {} }, "speak")).status, 400);
  assert.equal(s.calls(), 0);
  assert.equal(s.spent("sc:"), 0);
});

test("a visitor cannot reserve past their daily allowance, and other visitors are unaffected", async () => {
  // Every call costs its whole 10.5-credit reservation, so 25 credits allow two compiles.
  const s = studio({ spends: 10_500 });
  assert.equal((await s.post(sample)).status, 200);
  assert.equal((await s.post(sample)).status, 200);
  const refused = await s.post(sample);
  assert.equal(refused.status, 429);
  assert.match((await refused.json()).error, /budget/i);
  assert.equal(s.calls(), 2);
  assert.equal(s.spent("sc:total"), 21_000, "a refused reservation is rolled back");
  assert.equal((await s.post(sample, "compile", { "x-forwarded-for": "198.51.100.9" })).status, 200);
  assert.deepEqual([(await s.status()).remaining, (await s.status()).compiles], [3, 0], "spoken steps still fit; a compile does not");
});

test("the lifetime cap holds across days and visitors; the daily cap resets", async () => {
  let today = new Date("2026-12-26T10:00:00Z");
  const s = studio({ spends: 10_000, caps: { total: 31, daily: 21, visitor: 100 }, now: () => today });
  assert.equal((await s.post(sample)).status, 200);
  assert.equal((await s.post(sample)).status, 200);
  assert.equal((await s.post(sample, "compile", { "x-forwarded-for": "198.51.100.9" })).status, 429, "daily cap");
  today = new Date("2026-12-27T10:00:00Z");
  assert.equal((await s.post(sample)).status, 200);
  assert.equal((await s.post(sample, "compile", { "x-forwarded-for": "198.51.100.9" })).status, 429, "lifetime cap");
  assert.equal(s.calls(), 3);
  assert.equal(s.spent("sc:total"), 30_000);
});

test("a failed provider call keeps what was spent and refunds the rest", async () => {
  const rejected = studio({ spends: 150, fail: new OperatorError("A proposed quote does not match its original transcript segment.") });
  const response = await rejected.post(sample);
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /quote/);
  assert.equal(rejected.spent("sc:total"), 150);
  const broken = studio({ spends: 0, fail: new Error("secret internal detail") });
  const failure = await broken.post(sample);
  assert.equal(failure.status, 500);
  assert.doesNotMatch(JSON.stringify(await failure.json()), /secret/);
  assert.equal(broken.spent("sc:total"), 0);
});

test("an unavailable budget store fails closed before any provider call", async () => {
  const s = studio({ store: () => async () => { throw new Error("store offline"); } });
  assert.equal((await s.post(sample)).status, 503);
  assert.equal(s.calls(), 0);
  assert.deepEqual(await s.status(), off);
  assert.equal((await studio({ provider: false }).post(sample)).status, 503);
});

test("a refund that cannot be recorded still answers the visitor and leaves the whole hold in place", async () => {
  const s = studio({ spends: 1_500, store: memory => async commands => {
    if (commands[0]![0] === "DECRBY") throw new Error("store offline");
    return memory(commands);
  } });
  assert.equal((await s.post(sample)).status, 200);
  assert.equal(s.spent("sc:total"), 10_500);
});

test("the largest compile the adapter can make stays inside its reservation", async () => {
  // One 4,000-character line: 320 distinct letters, then control characters that are costly to escape.
  const line = Array.from({ length: 4_000 }, (_, i) => i < 320 ? String.fromCharCode(0x0d05 + i) : "\u0001").join("");
  const proposal = {
    title: "Largest lesson", edges: [],
    nodes: Array.from({ length: 8 }, (_, i) => ({
      id: "n" + i, kind: "action",
      anchor: { segmentId: "s1", quote: line.slice(2 * i, 2 * i + 300) },
      cueAnchor: { segmentId: "s1", quote: line.slice(2 * i + 1, 2 * i + 301) },
    })),
  };
  const clip = Buffer.alloc(44 + 32_000 * 30);
  silentPcmFixture().copy(clip, 0, 0, 44);
  clip.writeUInt32LE(clip.length - 8, 4);
  clip.writeUInt32LE(clip.length - 44, 40);
  const seen: string[] = [];
  let proposalBytes = 0;
  const s = studio({ provider: spend => new Sarvam("test-key", metered(spend, (async (url, init) => {
    const path = new URL(String(url)).pathname;
    seen.push(path);
    if (path === "/speech-to-text") return json({ transcript: line, language_code: "ml-IN" });
    if (path === "/translate") return json({ translated_text: "Synthetic translation." });
    proposalBytes = Buffer.byteLength(String(init?.body));
    return json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(proposal) } }] });
  }) as typeof fetch)) });
  const response = await s.post({ consent: true, wavBase64: clip.toString("base64"), sourceLanguage: "ml-IN", targetLanguage: "en-IN" });
  assert.equal(response.status, 200);
  assert.equal(seen.filter(path => path === "/translate").length, 16);
  assert.equal(s.spent("sc:total"), 245 + Math.ceil(proposalBytes / 100) + 50 + 16 * 300 * 2);
  assert.ok(s.spent("sc:total") <= 10_500, "the hold covers the bill, so the refund is never negative");
});

test("the meter prices each real adapter request before it is sent", async () => {
  const source = "ഒരു ചതുരക്കടലാസ് വയ്ക്കുക.\nമൂല മടക്കുക.";
  const quotes = source.split("\n");
  const proposal = {
    title: "Paper fold", edges: [{ from: "start", to: "finish", label: "" }],
    nodes: [
      { id: "start", kind: "start", anchor: { segmentId: "s1", quote: quotes[0] } },
      { id: "finish", kind: "finish", anchor: { segmentId: "s2", quote: quotes[1] } },
    ],
  };
  const reply = json;
  let proposalBytes = 0;
  const wav = silentPcmFixture();
  let spent = 0;
  const sarvam = new Sarvam("test-key", metered(milli => { spent += milli; }, (async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === "/speech-to-text") return reply({ transcript: source, language_code: "ml-IN" });
    if (path === "/v2/chat/completions") {
      proposalBytes = Buffer.byteLength(String(init?.body));
      return reply({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(proposal) } }] });
    }
    if (path === "/translate") return reply({ translated_text: "Synthetic translation." });
    return reply({ audios: [wav.toString("base64")] });
  }) as typeof fetch));

  await sarvam.draft({ transcript: source, sourceLanguage: "ml-IN", targetLanguage: "en-IN" });
  const text = Math.ceil(proposalBytes / 100) + 50 + 2 * (quotes[0]!.length + quotes[1]!.length);
  assert.ok(proposalBytes > 1_000);
  assert.equal(spent, text, "a proposal priced from its request size, plus two credits per thousand translated characters");

  spent = 0;
  await sarvam.draft({ clip: new Uint8Array(wav), sourceLanguage: "ml-IN", targetLanguage: "en-IN" });
  assert.equal(spent, text + 9, "100 ms of audio is billed as one whole second at 0.49 credits a minute");

  spent = 0;
  const c = exampleCorrection;
  const project = publish(reviewDraft(reviewDraft(editCue(createProject(), c.nodeId, c.sourceCue, c.learnerCue), "source"), "translation"));
  await sarvam.speak(JSON.parse(exportRelease(project, 1)), "tuck");
  const node = project.releases[0]!.graph.nodes.find(step => step.id === "tuck")!;
  assert.equal(spent, 3 * (node.translation + "\n" + node.cue).length, "three credits per thousand spoken characters");

  spent = 0;
  const offline = new Sarvam("test-key", metered(milli => { spent += milli; }, (async () => { throw new Error("network down"); }) as typeof fetch));
  await assert.rejects(offline.draft({ transcript: source, sourceLanguage: "ml-IN", targetLanguage: "en-IN" }), /failed or timed out/);
  assert.ok(spent > 50, "a request that fails in transit is still counted");
});

test("the Upstash store posts one authenticated pipeline and refuses error replies", async () => {
  const seen: { url: string; authorization: string | null; body: unknown }[] = [];
  const ok = upstash("https://store.example/", "token-1", (async (url, init) => {
    seen.push({ url: String(url), authorization: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify([{ result: 7 }, { result: null }, { result: "12" }]));
  }) as typeof fetch);
  assert.deepEqual(await ok([["INCRBY", "a", 7], ["GET", "b"], ["GET", "c"]]), [7, 0, 12]);
  assert.deepEqual(seen, [{ url: "https://store.example/pipeline", authorization: "Bearer token-1", body: [["INCRBY", "a", 7], ["GET", "b"], ["GET", "c"]] }]);
  const respond = (body: string, status = 200) => upstash("https://store.example", "t", (async () => new Response(body, { status })) as typeof fetch);
  await assert.rejects(respond(JSON.stringify([{ error: "ERR wrong type" }]))([["GET", "a"]]), /budget store/i);
  await assert.rejects(respond(JSON.stringify([{ result: "not a number" }]))([["GET", "a"]]), /budget store/i);
  await assert.rejects(respond("unauthorized", 401)([["GET", "a"]]), /budget store/i);
  await assert.rejects(respond(JSON.stringify([]))([["GET", "a"]]), /budget store/i);
});

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
// Not imported from local-operator.ts: its static file serving would be traced into the server bundle.
import { OperatorError, compileBody, maxClipBytes, speakBody, type LocalProvider } from "./sarvam.ts";
import type { LabsOperator } from "./labs/operator.ts";
import { LabError } from "./labs/transport.ts";

/** Runs Redis commands in order and returns each reply as an integer. */
export type Store = (commands: (string | number)[][]) => Promise<number[]>;
type Spend = (milli: number) => void;
export type Caps = { total: number; daily: number; visitor: number };

// Amounts are thousandths of a Sarvam credit (one credit is ₹1), so the store only holds integers.
// Pay-as-you-go prices read from docs.sarvam.ai/api/getting-started/pricing on 2026-12-25.
const audioSecond = 49 / 6; // ₹0.49 a minute
const translatedCharacter = 2; // ₹2 per 1,000 characters
const spokenCharacter = 3; // Bulbul v3, ₹3 per 1,000 characters
const dictatedSecond = 25 / 3; // Dictate, ₹0.50 a minute
const extractedPage = 1_000; // Document AI extract in basic mode, ₹1 a page
const prismByte = 0.004; // sarvam-prism, ₹4 per million input tokens and nothing for output
// Chat models, per input and output token (₹ per million tokens divided by 1,000). A request is
// charged as an upper bound: every request byte as one input token, plus its whole max_tokens.
// sarvam-105b is listed at an introductory price ending with 2026, so read the list again in January.
const chatToken: Record<string, [number, number]> = { "sarvam-105b": [0.01, 0.025], "glm5.3-flash": [0.0135, 0.045] };
// The largest bill one request can cause, held before the call and refunded down to the metered
// spend. compile: 30 s of audio (245), one proposal for a 4,000-character transcript (under 400)
// and sixteen 300-character quotes (9,600). speak: one 400-character step. rehearse: 8,000
// characters of step context to glm5.3-flash with 800 output tokens (under 400). triage: 6,000
// characters to Prism (under 80). dictate: 30 s (259). document: one page.
const reservation = { compile: 10_500, speak: 1_200, rehearse: 500, triage: 100, dictate: 300, document: 1_000 };
type Operation = keyof typeof reservation;
const maxBodyBytes = 1_600_000;

/** Price one outgoing provider request. A request with no price is never sent. */
function callCost(url: string, init?: RequestInit): number {
  const path = new URL(url).pathname;
  const body = init?.body;
  if ((init?.method ?? "GET") === "GET") {
    // Polling a document job that was already paid for.
    if (/^\/doc-ai\/v1\/job\/[A-Za-z0-9_-]{1,120}\/(status|results)$/u.test(path)) return 0;
  } else if (body instanceof FormData) {
    const file = body.get("file");
    // Billed per second: count a started second as a whole one.
    const seconds = Math.ceil((file instanceof Blob ? file.size : maxClipBytes) / 32_000);
    if (path === "/speech-to-text") return Math.ceil(seconds * audioSecond);
    if (path === "/v2/dictate") return Math.ceil(seconds * dictatedSecond);
    if (path === "/doc-ai/v1/job/extract" && body.get("mode") === "basic") return extractedPage;
  } else if (typeof body === "string") {
    const data = JSON.parse(body) as { input?: unknown; text?: unknown; model?: unknown; max_tokens?: unknown };
    const bytes = Buffer.byteLength(body);
    if (path === "/translate") return translatedCharacter * String(data.input ?? "").length;
    if (path === "/text-to-speech") return spokenCharacter * String(data.text ?? "").length;
    if (path === "/v2/systemone" && data.model === "sarvam-prism") return Math.ceil(bytes * prismByte);
    const price = path === "/v2/chat/completions" ? chatToken[String(data.model)] : undefined;
    if (price && typeof data.max_tokens === "number" && data.max_tokens > 0) {
      return Math.ceil(bytes * price[0]) + Math.ceil(data.max_tokens * price[1]);
    }
  }
  throw new Error("This provider request has no price, so it was not sent.");
}

/** Wrap the provider transport so every outgoing request is priced before it is sent. */
export function metered(spend: Spend, send: typeof fetch = fetch): typeof fetch {
  return (async (url, init) => {
    spend(callCost(String(url), init));
    return send(url, init);
  }) as typeof fetch;
}

/** Budget store on the Upstash Redis REST API: one pipeline request for each batch of commands. */
export function upstash(url: string, token: string, send: typeof fetch = fetch): Store {
  return async commands => {
    const response = await send(url.replace(/\/+$/u, "") + "/pipeline", {
      method: "POST", body: JSON.stringify(commands), signal: AbortSignal.timeout(5_000),
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    });
    const replies: unknown = response.ok ? await response.json().catch(() => null) : null;
    const numbers = Array.isArray(replies) && replies.length === commands.length
      ? replies.map((item: unknown) => typeof item === "object" && item !== null && !("error" in item)
        ? Number((item as { result?: unknown }).result ?? 0) : Number.NaN)
      : [Number.NaN];
    if (!numbers.every(Number.isSafeInteger)) throw new Error("The budget store returned an unusable reply.");
    return numbers;
  };
}

/**
 * A voice session's cost is not known and cannot be capped once the browser holds its address,
 * so a hosted deployment never issues one. There is no proxy here, only this answer.
 */
export function refuseVoiceCheckin(): Response {
  return reply(422, { error: "A voice check-in has no known price, so it cannot run on the shared demo budget. It runs only on the private local operator." });
}

/** Read at most maxBodyBytes of the request, whatever its Content-Length claims. */
async function boundedText(request: Request): Promise<string | undefined> {
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const part = await reader?.read();
    if (!part || part.done) break;
    total += part.value.byteLength;
    if (total > maxBodyBytes) {
      await reader!.cancel();
      return undefined;
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

function reply(status: number, value: unknown): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

/**
 * Public counterpart of the loopback operator. The provider key stays on the server, and every
 * request must fit a lifetime, a daily and a per-visitor credit cap held in the store. If the
 * store cannot be reached, nothing is sent to the provider.
 */
export function createHostedOperator(options: {
  store?: Store; provider?: (spend: Spend) => LocalProvider; labs?: (spend: Spend) => LabsOperator;
  caps: Caps; now?: () => Date;
}) {
  const { store, provider, labs } = options;
  const limits = [options.caps.total, options.caps.daily, options.caps.visitor].map(credits => credits * 1_000);
  function counters(request: Request): string[] {
    // ponytail: trusts the first X-Forwarded-For hop and, below, the Host header. Vercel sets both.
    // Behind another proxy, have it replace X-Forwarded-For and forward only this site's hostname,
    // or a visitor can dodge their own cap (never the other two).
    const visitor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const day = (options.now?.() ?? new Date()).toISOString().slice(0, 10);
    const hash = createHash("sha256").update(day + visitor).digest("hex").slice(0, 16);
    return ["sc:total", "sc:day:" + day, "sc:ip:" + day + ":" + hash];
  }

  return async function handle(request: Request, operation: string): Promise<Response> {
    if (operation === "voice") return refuseVoiceCheckin();
    if (request.method === "GET" && (operation === "status" || operation === "lab-status")) {
      // remaining counts the cheaper requests that still fit every cap (spoken steps, or cue-card
      // scans for the labs) and compiles counts compilations.
      // Neither the voice check-in nor the draft review has a known price, so both are listed as refused here.
      const listed = { voiceCheckin: "refused", ...(operation === "lab-status" ? { teacherQa: "refused" } : {}) };
      const off = { available: true, configured: false, hosted: true, remaining: 0, compiles: 0, ...listed };
      const unit = operation === "status" ? reservation.speak : reservation.document;
      if (!store || !(operation === "status" ? provider : labs)) return reply(200, off);
      try {
        const used = await store(counters(request).map(key => ["GET", key]));
        const left = Math.min(...used.map((milli, index) => limits[index]! - milli));
        const fits = (hold: number) => Math.max(0, Math.floor(left / hold));
        return reply(200, { ...off, configured: true, remaining: fits(unit), compiles: fits(reservation.compile) });
      } catch {
        return reply(200, off);
      }
    }
    if (request.method !== "POST" || (operation !== "compile" && operation !== "speak" && operation !== "lab")) {
      return reply(404, { error: "Unknown operation." });
    }
    const origin = request.headers.get("origin");
    const host = request.headers.get("host") ?? new URL(request.url).host;
    const site = request.headers.get("sec-fetch-site");
    if (!origin || !URL.canParse(origin) || new URL(origin).host !== host || (site && site !== "same-origin")) {
      return reply(403, { error: "Cross-origin request refused." });
    }
    if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      return reply(415, { error: "Send JSON only." });
    }
    const text = await boundedText(request);
    if (text === undefined) return reply(413, { error: "Request is too large." });
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      return reply(400, { error: "Invalid JSON." });
    }
    let charge: Operation;
    let run: ((spend: Spend) => Promise<unknown>) | undefined;
    if (operation === "lab") {
      const { kind, consent } = (body && typeof body === "object" ? body : {}) as { kind?: unknown; consent?: unknown };
      if (consent !== true) return reply(400, { error: "Explicit lab consent is required." });
      if (kind === "dubbing-start" || kind === "dubbing-output") {
        return reply(422, { error: "Dubbing costs too much for the shared demo budget. It runs only in the private local studio." });
      }
      if (kind === "teacher-qa") {
        return reply(422, { error: "Review draft has no known price, so it cannot run on the shared demo budget. It runs only on the private local operator." });
      }
      if (kind !== "rehearse" && kind !== "triage" && kind !== "dictate" && kind !== "document") {
        return reply(400, { error: "Choose one of the available labs." });
      }
      charge = kind;
      run = labs && (spend => labs(spend)(body));
    } else if (operation === "compile") {
      const parsed = compileBody.safeParse(body);
      if (!parsed.success) return reply(400, { error: "Consent and a bounded source are required." });
      const data = parsed.data;
      const source = "transcript" in data
        ? { transcript: data.transcript } : { clip: new Uint8Array(Buffer.from(data.wavBase64, "base64")) };
      charge = operation;
      run = provider && (spend => provider(spend).draft({ ...source, sourceLanguage: data.sourceLanguage, targetLanguage: data.targetLanguage }));
    } else {
      const parsed = speakBody.safeParse(body);
      if (!parsed.success) return reply(400, { error: "Consent, release and step are required." });
      charge = operation;
      run = provider && (spend => provider(spend).speak(parsed.data.release, parsed.data.nodeId));
    }
    if (!store || !run) return reply(503, { error: "The live studio is not configured on this deployment." });

    const keys = counters(request);
    const hold = reservation[charge];
    try {
      const after = await store([
        ...keys.map(key => ["INCRBY", key, hold]), ...keys.slice(1).map(key => ["EXPIRE", key, 172_800]),
      ]);
      if (limits.some((limit, index) => after[index]! > limit)) {
        await store(keys.map(key => ["DECRBY", key, hold]));
        return reply(429, { error: "The shared demo budget is used up for now. Try again tomorrow, or run the private local studio from the repository." });
      }
    } catch {
      return reply(503, { error: "The demo budget could not be checked, so nothing was sent to Sarvam." });
    }
    let spent = 0;
    try {
      const result = await run(milli => { spent += milli; });
      if (!Buffer.isBuffer(result)) return reply(200, result);
      return new Response(new Uint8Array(result), { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
    } catch (error) {
      return error instanceof OperatorError || error instanceof LabError
        ? reply(422, { error: error.message }) : reply(500, { error: "The live studio request failed." });
    } finally {
      // A refund that fails leaves the hold in place, which only makes the cap stricter.
      await store(keys.map(key => ["DECRBY", key, hold - spent])).catch(() => undefined);
    }
  };
}

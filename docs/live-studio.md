# Live studio: private, hosted and command line

How the three ways of calling Sarvam are built and bounded. The short version is in the [README](../README.md).

## Private live studio (recommended for your own lesson)

Configure your Sarvam key only in your terminal environment, then run:

```sh
npm ci
npm run build
npm run studio:local
```

Open the exact loopback URL printed by the operator (default http://127.0.0.1:4173). The Teach view now supports typed transcripts or locally recorded audio and explicit opt-in to Sarvam compilation, with teacher and learner selectors covering the ten Indian languages plus English in the [common Sarvam speech/translation capability set](https://docs.sarvam.ai/api/getting-started/supported-languages). The adapters support these language codes; native-script fixtures and mock tests do not establish all-language live speech or translation quality. The Learn view can request spoken guidance for a reviewed step. The server listens only on loopback, rejects different hosts/origins, requires a local session cookie and consent, limits input bytes and provider calls, and never exposes the key in browser state. The public static demo uses offline practice only. Clearing or replacing a project discards unsent inputs and prevents late responses from replacing it. Cancelling a request locally does not retract data already transmitted to Sarvam. Do not forward the local port, deploy this operator as a public service, or use it for safety-critical instruction.

## Hosted live studio (capped public demo)

`npm run build:live` builds a server deployment in which the same Teach and Learn screens call two bounded endpoints on their own origin, `/api/operator/compile` and `/api/operator/speak`. The Sarvam key stays in the server environment. The default `npm run build` is still the static export, which has no server and makes no provider calls.

Every live request first reserves its largest possible cost against three caps, and is then refunded down to the cost of the Sarvam calls it actually made, priced from the [published pay-as-you-go rates](https://docs.sarvam.ai/api/getting-started/pricing). A request that does not fit a cap is refused before anything is sent. If the budget store cannot be reached, live requests are refused.

| Server variable | Purpose | Default |
| --- | --- | --- |
| `SARVAM_API_KEY` | Provider key, server only | none: live requests stay off |
| `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or the `KV_REST_API_URL` and `KV_REST_API_TOKEN` pair that a Vercel Marketplace Upstash store sets | Budget counters | none: live requests stay off |
| `LIVE_CREDIT_CAP` | Credits the deployment may spend in total | 400 |
| `LIVE_DAILY_CREDIT_CAP` | Credits per UTC day | 100 |
| `LIVE_VISITOR_CREDIT_CAP` | Credits per visitor address per UTC day | 25 |

At those rates, compiling a 30-second recording with 600 characters of quoted steps comes to about 1.5 credits, and one spoken step to at most 1.2. These are estimates from the price list, not a measured bill. A graph proposal is charged at an upper bound (every request byte as one input token), and `sarvam-105b` is on introductory pricing listed as ending with 2026, so check the rates in `src/hosted-operator.ts` again in January. A request cut off mid-way keeps its whole reservation, which makes the caps stricter, never looser.

`vercel.json` selects the live build on Vercel. The per-visitor cap and the same-site check rely on the visitor address and hostname that the hosting proxy reports, which Vercel sets itself. Elsewhere, run `npm run build:live` and `npm run start:live` behind an HTTPS proxy that replaces `X-Forwarded-For` and forwards only your own hostname. Status checks and refused requests still use budget-store commands, so add a platform rate limit on `/api/operator/*`; if the store's quota runs out, live requests are refused. The lifetime counter is the `sc:total` key in the store, in thousandths of a credit.

The hosted path has been exercised with one real synthetic compile and one spoken step on a deployment. On 26 December it also compiled an invented Hindi lesson twice and spoke one of its steps: [what came back](skill-labs.md#one-new-lesson-end-to-end-2026-12-26-hosted-site-no-people). Its automated tests use synthetic fixtures and a stand-in store.

Four of the Skill Labs below also run on a hosted deployment through `/api/operator/lab`, under the same caps: rehearsal questions (at most 0.5 credits a request), report triage (0.1), Dictate (0.3) and one-page cue-card extraction (1). Dubbing stays in the private local studio, because it is priced at ₹40 a minute. A provider request with no known price is refused before it is sent.

## Optional command-line Sarvam operator

Use a local, trusted terminal with `SARVAM_API_KEY` configured as an environment variable. The operator calls Sarvam APIs only when explicitly invoked with `--consent`. Only use a recording or transcript you are authorized to send to Sarvam; cloud data retention depends on your workspace settings. Keep recording and project files outside the public repository. Do not put keys in `NEXT_PUBLIC_*` variables.

```sh
npm run sarvam:operator -- compile --consent lesson.txt ml-IN en-IN draft.json
npm run sarvam:operator -- compile-wav --consent lesson.wav ml-IN en-IN draft.json
npm run sarvam:operator -- speak --consent skill-release-v1.json tuck spoken-step.wav
```

For recording input, the operator accepts 16 kHz mono 16-bit PCM WAV up to 30 seconds. If you downloaded a WebM/M4A clip from the studio, convert locally using an available audio conversion tool before sending. Import the draft export from the operator in the studio, and only publish it after human review. The speech operation accepts a reviewed export and a valid step ID.

A recording’s compile response and `compile-wav` JSON can include a top-level `sourceTimings` list. Each entry identifies an exact `segmentId` and `quote`, with `startSeconds` and `endSeconds` reported by Sarvam for the first and last complete words. The compiler checks the entire word sequence against the transcript, including punctuation, and checks the times against the submitted clip duration. A repeated or partial quote has no interval. Missing or inconsistent word data leaves the draft usable with text evidence. The studio imports only the lesson graph. Timing metadata stays outside its review, release and playback flows. [Sarvam word timestamp reference](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe)

API contracts: [Saaras STT](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe), [Token Factory](https://docs.sarvam.ai/api/token-factory/chat-completions), [Sarvam Translate](https://docs.sarvam.ai/api-reference/text/translate-text), [Bulbul TTS](https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api). The manually dispatched main-only smoke workflow uses synthetic input; normal CI uses mocks. Passing mocked tests is not evidence of live API success. On December 25, the [manual live smoke](https://github.com/Abm32/skill-compiler/actions/runs/51655089570) passed on synthetic input: Sarvam 105B returned a source-linked proposal, Sarvam Translate returned nonempty learner wording, Bulbul returned WAV from a locally reviewed fixture, and Saaras produced a transcript-derived draft from the synthetic speech. This verifies endpoint transport and basic contract handling, not translation accuracy, pronunciation quality, or a physical learner outcome.

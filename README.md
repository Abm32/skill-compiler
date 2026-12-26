# Skill Compiler

Skill Compiler helps a teacher repair the instruction that leaves a learner stuck. In the synthetic Malayalam-to-English paper-parcel example, the teacher points to the original phrase, adds the missing cue, and reviews the learner's wording. Each release keeps its own instructions and step reports.

The hackathon prototype explores one question. Can a fresh learner follow a corrected instruction without the teacher standing beside them? The example is a software fixture. A physical learner trial is still needed.

## Why ask for the cue?

Read the [evidence-to-design rationale](docs/evidence.md): six primary studies, design implications, prior art, and the limits of our evidence.

In one study of procedural instruction, interviewing experts about decisions brought out details they had omitted during free recall. That observation motivates asking the teacher what the learner should look for. [Sullivan et al., Academic Medicine](https://pubmed.ncbi.nlm.nih.gov/24667500/)

Across 17 translation directions, a separate study found that negation could affect meaning in machine translation. A bilingual review of quantities, orientation and negation is part of the proposed release process. [Hossain et al., Findings of EMNLP](https://aclanthology.org/2020.findings-emnlp.345/)

## Project status

Development began during the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon) in the Learn a New Skill track. The first delivery is an offline, source-linked teaching and debugging workflow with a selectable branching graph, source evidence panel, explicit release checks, and a focused learner view. Malformed or dense imported graphs fall back to the inspectable text map. Public examples use invented instructions for folding an empty sheet of paper.

## Run locally

Use Node 24+ and npm:

```sh
npm ci
npm test
npm run dev
```

Open the local development URL printed by Next.js. The studio works offline with a synthetic paper parcel lesson. Use **New synthetic practice** to load a fresh Malayalam-source sample in Bengali, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu or English. You must explicitly confirm replacing the current project, including its history. Each sample uses authored native-script example wording, including branch conditions and the missing-cue correction. These are not independently language-reviewed translations or live provider output, and interface chrome remains English. All language variants still require local source and learner reviews before release. Select the highlighted missing cue, repair it using a teacher's exact clarification, review the source and translation, and publish a release. In Learn, navigate the steps or report a question. Revise and publish a second version to see its change history. JSON imports always become unreviewed drafts; local history is kept in browser storage until cleared.

`npm run build` creates a static export in `out/`. Serve it locally with `python3 -m http.server 4173 --bind 127.0.0.1 --directory out`. The offline static studio does not upload a key or recording. A downloaded clip remains local.

The [paper-parcel pilot protocol](docs/learner-pilot.md) includes a predefined physical scoring rule, fair baseline and blank observation sheet.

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

The hosted path has been exercised with one real synthetic compile and one spoken step on a deployment. Its automated tests use synthetic fixtures and a stand-in store.

Four of the Skill Labs below also run on a hosted deployment through `/api/operator/lab`, under the same caps: rehearsal questions (at most 0.5 credits a request), report triage (0.1), Dictate (0.3) and one-page cue-card extraction (1). Dubbing stays in the private local studio, because it is priced at ₹40 a minute. A provider request with no known price is refused before it is sent.

## Optional Skill Labs
Open **Skill Labs** from the lesson studio. The five local operator experiments are independent from the main three lesson stages. Token Factory's open-weight GLM asks source-linked rehearsal questions; Prism suggests a report inbox route; Document AI extracts reviewable candidates from one synthetic cue-card photo; Dictate returns raw and cleaned question text separately; Content Studio starts one single-narrator, no-cloning dubbing job for a short original synthetic spoken clip and checks complete exports on demand. No lab automatically changes a graph, closes a report, approves a release, or publishes a file. The public offline preview makes none of these cloud calls. Normal CI validates request/response and UI behavior with mocks; **live verification: on 2026-12-25 the rehearsal, triage, Dictate and cue-card adapters each completed one real request with synthetic input; dubbing has not been run live**. Dubbing consumes more credits than the text labs; do not create a duplicate job on failure or delay.

Voice Agents and Cowork require an authenticated Sarvam workspace and a configured agent. Both agents exist in the project owner's private workspace and were tested there by hand. The practice check-in agent can be reached only through Talk it through in Learn on the private operator, described under Voice check-in. The Teacher QA agent is not connected to this app: Sarvam refuses a direct API or CLI call to it ("not deployed"), so the only route is copy and paste by hand, described under Outside review by hand. Both Labs cards stay setup cards. See [workspace agent instructions and acceptance checks](docs/agent-labs.md).

### Voice check-in (Voice Agents, private operator only)

A learner who is stuck on a released step can be offered a short voice session with one existing Sarvam Voice Agent, which asks a single clarifying question. The browser uses Sarvam's web SDK (`@sarvam/voice-agents-sdk`, pinned to 0.0.42) with `baseUrl` set to `/api/operator/voice/` and an empty `apiKey`. The SDK then asks the local operator for a single-use signed `wss:` address, and the operator requests it from Sarvam with the key it holds. The operator ignores the ids, query and key in the browser's request and builds the upstream request only from its own configuration. It returns just `{ url, reference_id }`, and only when the address is `wss:` on a `sarvam.ai` subdomain. The agent never changes a lesson: `learnerWordsFromTranscript` in `src/labs/voice-checkin.ts` keeps only the learner's own lines, which the screen shows for confirmation before they can become the usual version-pinned stuck report.

Set these five variables in the terminal that runs `npm run studio:local`: `SARVAM_VOICE_API_KEY`, `SARVAM_VOICE_ORG_ID`, `SARVAM_VOICE_WORKSPACE_ID`, `SARVAM_VOICE_APP_ID` and `SARVAM_VOICE_AGENT_VERSION` (a positive whole number). Voice Agents needs its own API key; the main `SARVAM_API_KEY` is rejected by that product. `GET /api/operator/status` and `/api/operator/lab-status` report `voiceCheckin` as `available`, `not_configured` or `refused`.

The request needs the local session cookie, a same-origin fetch and the header `X-Skill-Consent: voice-checkin`, which a screen sends only after the learner agrees to a voice session. The operator issues one address at a time, at most one every 20 seconds and five per run; restart it to issue more. It cannot end a session once the browser holds the address, so the 90-second limit (`voiceCheckinMaxSessionMs`) is enforced by the screen. When the check-in is configured, the local pages' content security policy also allows `wss://*.sarvam.ai` connections and `blob:` scripts for the SDK's audio worklet. A session's cost is not known to this app, so the hosted demo has no such proxy: it answers 422 and lists the check-in as `refused`. The static demo has no server and cannot run it.

In Learn, the "Stuck here?" panel offers **Talk it through** when the operator reports the check-in as `available`; otherwise it shows one line saying why not. The learner first agrees that their voice is sent to Sarvam and cloud-processed for one check-in of at most 90 seconds. The browser asks for the microphone before it asks for an address, so a refused microphone costs nothing. The SDK is downloaded only at that point, never by the static demo or by a studio that does not start a check-in. During the session the agent orb follows the SDK's real state, a countdown runs from 1:30 and the screen ends the session at zero. Leaving the step, the release, Learn or the page, or clearing the project, ends the session, closes its connection and releases the microphone. Afterwards the learner sees their own words in an editable field: "Use as my question" copies them into the typed question, which the learner still has to send, and "Discard" keeps nothing. The agent's words are never offered for the report.

**Console output.** The SDK has no logging switch. As published it writes each session's signed address and every transcript line to the browser console. `scripts/patch-voice-sdk.ts` removes exactly seven statements from the installed package: the two that print the address, the two that print the socket's error event (which carries the address), the one that prints a raw message, and the two that print each transcript message. It runs as the `postinstall` script, so `npm ci` applies it on a developer machine, in CI and on Vercel. It stops the install if the SDK is any version other than 0.0.42 or if a listed statement is not where it expects it, so an SDK update cannot skip it silently. The browser tests collect every console line of a scripted session and fail if one contains the session address or a spoken word. Two things remain: the SDK still prints the operator's own request path, which holds only placeholder ids, and the browser itself names the address in its own error message if a connection to it fails.

**Packages the browser never loads.** The SDK also declares `ts-node`, the native audio packages `speaker` and `node-record-lpcm16`, and the npm package `node` (a second Node binary). Its browser entry uses none of them, and `speaker` has two open high-severity advisories with no fixed release. npm cannot remove a dependency of a dependency, so `package.json` declares those four names as links to the empty folder `stubs/not-installed` and its `overrides` point the SDK at the same links. Nothing is downloaded or built for them.

**What has been tested.** Two real sessions have run end to end through the local operator, each with one synthetic spoken sentence played through Chromium's fake microphone. The first (2026-12-25) ran before the console statements were removed. The second (2026-12-26) ran on commit `877f7d5`, the build with the statements removed and the microphone fix ([CI run for that commit](https://github.com/Abm32/skill-compiler/actions/runs/51829091112)). In it the address request returned 200, the sentence was transcribed correctly, the agent asked one clarifying question and ended the session itself after 32 seconds, both microphone tracks were ended afterwards, and nothing was sent to the teacher. The console held three lines, none with the session address, the Sarvam host or a transcribed word: the SDK's line with the operator's own request path, and two browser errors for a resource answering 404. The page's missing icon file produces that error with no voice session running; the run did not record which resource each of the two named. That session also found a defect. The agent answered before the sentence was finished, Sarvam then sent the cut-off first half again at the start of the full line, and the words offered for confirmation held that half twice. The commit after `877f7d5` keeps the fuller line only and has a unit test in the order the real session produced; that fix has not been run against Sarvam. [A screen recording of the second session](docs/media/voice-checkin-real-session.mp4) (42 seconds, no sound, no ids or addresses on screen) shows all of it, including the repeated half at the end. Everything else is covered by browser tests that play a scripted session over a replaced WebSocket with Chromium's fake microphone: consent, refusals, a dropped connection, the 90-second limit, and cleanup on every way of leaving. Still untested: a human voice on a real microphone, and any browser other than Chromium.

### Outside review by hand (Cowork, copy and paste)

Debug's step inspector has **Copy review request**. It puts a review request for the current draft on the clipboard and shows the same text in a read-only box: fixed instructions, then the draft's steps and original-language segments (`buildTeacherQaMessage` in `src/labs/teacher-qa.ts`). The teacher pastes that text into their own Cowork reviewer themselves, which sends the lesson text to Sarvam, and pastes the reviewer's reply back into the second box. The app itself sends nothing: this flow makes no network request, so it works the same on the offline preview, the hosted site and the private studio, and needs no key or operator.

**Check reply** treats the pasted text as untrusted. It keeps at most three items, and only those that name a segment of this draft and quote that segment's original words exactly. A quote taken from a translation, an unknown segment, a duplicate, an item past the third, a malformed item or an unusable concern is dropped, and the screen says how many were dropped for each reason. Every copied request carries a fresh request ID, and the request asks the reviewer to answer as `{"requestId": ..., "suggestions": [...]}`. A reply is looked at only when it repeats the ID of the request on screen, so a reply to an earlier or different request, a bare list and plain prose are refused with the reason shown (`replyRequestId` in the same file). Copying a request again makes a new ID and clears the reply box. A reply is also checked only against the exact draft revision its request was copied from: if the draft changed in between, the reply is refused, and any later edit discards the suggestions already on screen. What survives is shown beside the teacher's own words with a link to the step. It never edits the draft, ticks a review or changes whether Publish is enabled.

**One real run (2026-12-26).** The request for the synthetic paper-parcel draft was copied from this app, pasted by hand into the private Teacher QA agent in the project owner's Cowork workspace, and the agent's reply was copied back with Cowork's own copy button and pasted here. The reply repeated the request ID and held three suggestions; all three named a real segment and quoted its Malayalam words exactly, so all three were kept and none was dropped. The first one was the tuck step's missing cue. [What the app showed](docs/media/outside-review-real-suggestions.png). Pasted into a later request for the same draft, the same reply was refused because it repeats the earlier request's ID ([screenshot](docs/media/outside-review-stale-reply-refused.png)). The reply is kept unchanged as `tests/fixtures/cowork-reply-2026-12-26.json` and a unit test checks it against the draft.

This is one manual run with invented input, not a measure of how useful the reviewer is. The app made no network request during it, and it is not connected to Cowork: a person carries the text both ways. Still unverified: a reply over 20,000 characters, a reviewer that wraps its answer in prose containing braces, and any draft other than the sample.

### Lab test evidence (2026-12-25, IST, synthetic input only)

| Lab | Sarvam product | What was run | Actual outcome |
| --- | --- | --- | --- |
| Rehearse a step | Token Factory (open-weight chat) | Adapter called directly; then through the hosted site | Direct: 200, one source-cited question. Hosted: 200, but an empty candidate list for a very short input |
| Route learner confusion | Prism | Adapter called directly; then through the hosted site | Direct: 200, probability 0.86. Hosted: 200, probability 0.71. Both routed to manual review |
| Clean a spoken question | Dictate | Adapter called directly with a short synthetic speech clip | 200, clip transcribed. Hosted route implemented, not separately live-tested |
| Scan a cue card | Document AI | Adapter called directly with one generated cue-card image | Job accepted (201), results 200 in about 6 s, materials extracted. Hosted route implemented, not separately live-tested |
| Dub a micro-lesson | Content Studio (dubbing) | Not run against the provider | Local-only prototype. The hosted site refuses it with 422 for cost control |
| Practice check-in | Voice Agents | Private draft agent, no tools, phone number, campaign or knowledge base; tested in the workspace test panel by **text chat** | Asked one clarifying question about the tuck step, then referred the learner to the reviewed guide or teacher; gave no folding instruction. No voice session was run in the test panel and the edited greeting was not regenerated. Two voice sessions were later run through this app, as described under Voice check-in |
| Teacher QA assistant | Cowork | Private agent built in the Cowork agent builder, no connectors, one skill; tested in Playground with the synthetic paper-parcel draft | First run: three candidate issues, quoted from the English translations. After the prompt required source quotes: three candidate issues, each with a `segmentId` and a verbatim Malayalam source quote. Asked to approve the lesson, it refused and left the decision with the teacher |

Other hosted checks from the same day: a lab request without consent returned 400. The rerun Cowork review did not list the deliberately empty tuck cue among its three items; the first run did. These are single manual runs, not accuracy measurements.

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

## Reproduce the judging walkthrough

The [Judging walkthrough](https://github.com/Abm32/skill-compiler/actions/workflows/judging-walkthrough.yml) workflow captures the actual offline application in a fresh Chromium session. It generates a silent, captioned 72-second MP4, nine original UI frames, two mobile viewport captures and a manifest from an asserted synthetic Teach → Debug → Learn → revised release flow. It does not send requests to Sarvam or simulate a physical learning outcome. The separately linked live smoke establishes only the API contract behavior.

To reproduce on a Linux developer machine with Node 24+, Python 3, Chromium via Playwright, FFmpeg/FFprobe (with drawtext/libx264) and DejaVu/Noto Malayalam fonts:

```sh
npm ci
npm run build
npx playwright install --with-deps chromium
python3 -m http.server 4173 --bind 127.0.0.1 --directory out
# In a separate terminal, in the repository:
node --import tsx scripts/capture-demo.ts
```

Review the result at `test-results/judging-walkthrough/skill-compiler-walkthrough.mp4`. The output is generated, ignored by Git, and contains no participant data, private recording or API key.

## Limitations

The validator verifies structural and literal-source constraints. Local approvals are not cryptographic signatures or verified identities, and a supporting quote does not establish semantic correctness. No population-level learning claim or physical learner result is made until tested and recorded. The static public studio makes no provider calls. The hosted live studio exposes only the two bounded, budget-capped operations described above.

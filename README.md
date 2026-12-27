# Skill Compiler

**Explain a skill once. Find the step that leaves a learner stuck.**

A teacher explains a hands-on skill in their own language. Skill Compiler turns that explanation into a step-by-step lesson in the learner's language, points at the instruction with nothing to look for, and releases it only after the teacher has reviewed it. A learner who still gets stuck sends a question that lands on the exact step and release it came from.

**[Try it live](https://skill-compiler.vercel.app)** · [Watch the walkthrough (72 s, no sound)](public/walkthrough.mp4) · [Offline copy](https://abm32.github.io/skill-compiler/) · Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon), Learn a New Skill track

[![The first screen: a form to make a lesson from your own words, with the two languages to choose first, and an offer to try the sample lesson](docs/media/first-screen.png)](https://skill-compiler.vercel.app)

## Try it in 60 seconds

No sign-up, no microphone and no key. The sample lesson is a teacher's Malayalam explanation of folding a paper parcel, compiled into English steps.

The screens use everyday words on purpose: there are three stages, **Teach**, **Check** and **Learn**, and no step asks the teacher to know a technical term.

1. Open **https://skill-compiler.vercel.app**. The first screen asks for your own lesson (the offline copy cannot make lessons, so it opens straight on the sample). Under *Want to see how it works first?*, press **Try the sample lesson**. The lesson is a numbered list of steps, and one of them is flagged: it does not say what to look for.
2. Press **Fix it** (you can also tap the flagged step). Under *What should the learner look for?*, press **Fill in an example**, then **Save**.
3. Read the steps side by side, then press **Yes, this is what I said**, **Yes, it means the same** and **Finish version 1**.
4. Press **Open the lesson** and move through it with **Next step**.
5. On any step, type a question under *Stuck here?* and press **Send to teacher**, then **I am the teacher: fix this step**. The question is attached to that step of version 1.

To see Sarvam work on your own words, use **Make a lesson from your words**, the first thing on the hosted site (press **Start over** in the menu to get back to it): choose the language you speak and the language the learner reads, type a short explanation or record up to 25 seconds, tick the permission box and press **Make my lesson**. In Learn, a finished step can be read aloud. The hosted site spends from a small capped budget, so these two may be refused when the day's budget is used up. The five steps above run in the browser and never are.

The menu's **Sample lesson for a learner who reads** loads the same lesson for a learner in Bengali, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu or English. Files, Skill Labs and the outside reviewer are in the menu and under **More tools**, out of the teacher's way.

## Why the screens are this plain

The people this is for teach with their hands, not with software. Three findings shaped the screens:

- **One thing at a time.** GOV.UK's design guidance says to start with one question per page, because it helps people understand what they are asked and focus on the answer ([question pages](https://design-system.service.gov.uk/patterns/question-pages/)). The agent says one thing to do, and there is one gold button.
- **Plain words.** In a Nielsen Norman Group study, rewriting a site in simpler words raised task success for lower-literacy readers from 46% to 82% ([study](https://www.nngroup.com/articles/writing-for-lower-literacy-users/)). The screens say "what to look for", "your words" and "finish", and keep the code's own terms out of sight.
- **Reading is not the only way in.** Google's research with new internet users asks designers to "get beyond language" ([article](https://design.google/library/connectivity-culture-and-credit)). A teacher can say the lesson instead of typing it, and a learner can hear a step. The interface text itself is still English only.

None of this has been tried with a real teacher or learner yet; see Limits.

## What is different

Most learning apps start from the learner. This one starts from the teacher, because a learner often gets stuck on a hands-on skill at something the teacher never said.

- **Every step quotes the teacher.** A step points at exact words in the source transcript, and the learner's translation sits beside them.
- **It looks for the missing cue.** A step that tells the learner what to do, but not what they should see or feel when it is right, is flagged. The teacher answers in their own words and that answer becomes part of the source.
- **Nothing is released by a model.** A lesson is published only after a person has checked the source and the translation, with quantities, direction, negation and branch conditions laid side by side.
- **Releases are versioned.** A learner's question is pinned to the step and the release it was asked about, so the teacher repairs that step and publishes a new version with a visible change history.

## What each Sarvam product does

| Product | Its job here | Without it | Runs on | Code |
| --- | --- | --- | --- | --- |
| Saaras | Transcribes the teacher's recording, with word timings | The teacher has to type the explanation | Hosted site, local studio | [`src/sarvam.ts`](src/sarvam.ts) |
| Sarvam 105B | Proposes the steps and branches, each quoting the teacher's words | No draft lesson to review | Hosted site, local studio | [`src/sarvam.ts`](src/sarvam.ts) |
| Sarvam Translate | Writes each step in the learner's language | The learner needs the teacher's language | Hosted site, local studio | [`src/sarvam.ts`](src/sarvam.ts) |
| Bulbul | Reads a reviewed step aloud in Learn | The learner has to read while their hands are busy | Hosted site, local studio | [`src/sarvam.ts`](src/sarvam.ts) |
| Token Factory | An open-weight model asks rehearsal questions about one step, citing its source | No practice before the real attempt | Skill Labs on the hosted site, local studio | [`src/labs/rehearse.ts`](src/labs/rehearse.ts) |
| Prism | Suggests where a learner's question should go, with a probability | The teacher sorts every question by hand | Skill Labs on the hosted site, local studio | [`src/labs/triage.ts`](src/labs/triage.ts) |
| Dictate | Cleans up a spoken question and keeps the raw text beside it | Questions have to be typed | Skill Labs on the hosted site, local studio | [`src/labs/dictate.ts`](src/labs/dictate.ts) |
| Document AI | Reads a photo of a cue card into candidates the teacher can accept | Paper notes are retyped | Skill Labs on the hosted site, local studio | [`src/labs/document.ts`](src/labs/document.ts) |
| Voice Agents | *Talk it through*: a stuck learner speaks, the agent asks one clarifying question, and only the learner's own words are kept | The learner has to put the problem into writing | Local studio only | [`src/labs/voice-checkin.ts`](src/labs/voice-checkin.ts), [`app/components/voice-session.ts`](app/components/voice-session.ts) |
| Content Studio | Dubs a short lesson clip into another language | One recording per language | Local studio only; not yet run against Sarvam | [`src/labs/dubbing.ts`](src/labs/dubbing.ts) |
| Cowork | A Teacher QA agent built in the Cowork agent builder reviews a draft and quotes the source | No second reader before release | Inside Cowork only; not connected to this app. Debug can copy a review request and check a reply pasted back by hand: [how, and one real run](docs/skill-labs.md#outside-review-by-hand-cowork-copy-and-paste) | [`docs/agent-labs.md`](docs/agent-labs.md), [`src/labs/teacher-qa.ts`](src/labs/teacher-qa.ts) |

No model output changes a lesson, closes a question, approves a release or publishes a file by itself. What was run against Sarvam, and what came back, is in [Skill Labs, voice check-in and test evidence](docs/skill-labs.md).

## One real run, and what went wrong

A voice check-in through Sarvam Voice Agents on 26 December 2026, with one synthetic sentence played through a fake microphone. No person spoke.

- **The learner's sentence, as Sarvam transcribed it:** "I am stuck on the 2nd step. I cannot tell which flap goes under the other one."
- **The agent's reply:** "Hmm, okay. So, you're stuck on the second step and you're not sure which flap goes under the other one. Just to be clear, are you referring to the left flap or the right one?"
- **What happened next:** the agent ended the session itself after 32 seconds and the microphone was released. Nothing reached the teacher; the learner's words were shown for confirmation first.
- **What went wrong:** the agent started answering before the sentence was finished. Sarvam then sent the cut-off first half again at the start of the full line, so the words offered for confirmation said "I am stuck on the 2nd step." twice.
- **The fix:** when one learner line begins with the line before it, only the fuller one is kept. A unit test replays the order the real session produced. The fix has not been run against Sarvam again.

[The screen recording of that session](docs/media/voice-checkin-real-session.mp4) (42 seconds, no sound) was made before the fix and shows the repeated half at the end.

A new lesson, also on 26 December: a seven-sentence Hindi explanation of threading a needle, invented for the test, went through Teach, Debug and Learn on the hosted site in a scripted browser, with no person taking part. (The stage then called Debug is now called Check.) Sarvam Translate changed the meaning of five of the seven steps (one hand-span became "one of the walls"), and Sarvam 105B twice returned a choice with only one way out, which left a draft that could not be published. The translations were caught at the review step and rewritten. Both faults led to changes: a draft's structure is now repaired when it comes back, and the steps are translated together in one request, which left two of the seven wrong on the same text. Later runs showed the model's structure differs from one compile to the next, and one draft left two of the teacher's sentences out; a repaired draft is now labelled, the unquoted words are listed, and the teacher must confirm both before review. The lesson was released, three novice-style questions were pinned to their steps, and the repair became v2. [The full account, with screens](docs/skill-labs.md#one-new-lesson-end-to-end-2026-12-26-hosted-site-no-people).

Another example, from the Teacher QA agent inside Cowork: its first review quoted the English translations instead of the teacher's words. After the prompt required source quotes it quoted the Malayalam source, but that rerun no longer listed the deliberately empty cue. Single runs like these are why a reviewer's suggestions are treated as candidates and never as approval.

## Why the missing cue?

Read the [evidence-to-design rationale](docs/evidence.md): six primary studies, design implications, prior art, and the limits of our evidence.

In one study of procedural instruction, interviewing experts about decisions brought out details they had omitted during free recall. That observation motivates asking the teacher what the learner should look for. [Sullivan et al., Academic Medicine](https://pubmed.ncbi.nlm.nih.gov/24667500/)

Across 17 translation directions, a separate study found that negation could affect meaning in machine translation. A bilingual review of quantities, orientation and negation is part of the proposed release process. [Hossain et al., Findings of EMNLP](https://aclanthology.org/2020.findings-emnlp.345/)

## Run locally

Use Node 24+ and npm:

```sh
npm ci
npm test
npm run dev
```

Open the local development URL printed by Next.js. The studio works offline with the sample lesson and makes no Sarvam calls.

`npm run build` creates a static export in `out/`. Serve it locally with `python3 -m http.server 4173 --bind 127.0.0.1 --directory out`. The offline static studio does not upload a key or recording. A downloaded clip remains local.

To call Sarvam with your own key on your own machine, set `SARVAM_API_KEY` in your terminal environment and run:

```sh
npm ci
npm run build
npm run studio:local
```

Open the exact loopback URL printed by the operator (default http://127.0.0.1:4173). The key stays in that terminal and never reaches the browser. [Live studio: private, hosted and command line](docs/live-studio.md) covers the local operator, the capped hosted deployment with its three credit caps, and the command-line operator.

## Reproduce the walkthrough video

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

## Limits

- **No learner has tried it yet.** The paper-parcel lesson and every test input are invented. The [learner pilot protocol](docs/learner-pilot.md) has a scoring rule, a fair baseline and a blank observation sheet, and has not been run. No learning outcome is claimed.
- **Sample translations are not language-reviewed.** The Indian-language samples use authored example wording, not independently reviewed translations or live Sarvam output. The interface text is English.
- **Checks are structural.** The validator confirms that a step quotes the source exactly. A matching quote does not prove the step is correct. Local approvals are not signatures or verified identities.
- **Sarvam calls were single runs.** Every product in the table except Content Studio has been run at least once with invented input, the Cowork agent only inside Cowork. That shows the calls work, not that transcription, translation or speech quality holds across languages.
- **The hosted site is capped.** It exposes only bounded, budget-capped operations and refuses anything with no known price, including the voice check-in and dubbing.
- JSON imports always become unreviewed drafts. Local history is kept in browser storage until cleared. Do not use this for safety-critical instruction.

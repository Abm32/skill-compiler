# From a learning problem to Skill Compiler

## The failure we are testing

A teacher says in Malayalam, “Tuck it underneath.” An accurate English translation still leaves a learner wondering which layer matters and how to tell whether the step is finished. That example is illustrative, not a collected interview. The research question is whether a teacher can repair one missing cue after a learner encounters it, then improve the instructions available to the next learner.

There are two separate failures: the speaker may leave out a cue, and translation can change the meaning of a cue that was actually spoken. Neither producing fluent prose nor transcribing the original audio solves both.

## Evidence and design decisions

| Primary research | What the authors observed | Decision in Skill Compiler |
| --- | --- | --- |
| [Sullivan et al., Academic Medicine (2014)](https://doi.org/10.1097/ACM.0000000000000224) | Three specialist instructors describing one procedure omitted an average of 51% of actions and 73% of decisions from the comparison task list. In their elicitation interviews, coverage rose from 44% in unprompted recall to 66% after questioning. | Ask the teacher for an observable cue rather than generating missing instructions. Show the literal evidence and store the teacher's correction as a new source segment. |
| [Hinds, Patterson & Pfeffer, Journal of Applied Psychology (2001)](https://doi.org/10.1037/0021-9010.86.6.1232) | In circuit-wiring experiments, beginner instructions helped novices on the original task, while expert instructions helped with a different task in the same domain. | Keep concrete cues linked to original expert reasoning. Do not equate replaying one procedure with transferable expertise. |
| [Clark & Krych, Journal of Memory and Language (2004)](https://doi.org/10.1016/j.jml.2003.08.004) | In a model-building experiment, incorrect finished models occurred in 39% of recorded-only attempts versus 5% of a comparable interactive, workspace-hidden condition. | A learner can point to the exact confusing step and version; the teacher changes a specific instruction instead of adding an unrelated tutorial. |
| [Hossain et al., Findings of EMNLP (2020)](https://aclanthology.org/2020.findings-emnlp.345/) | The analysis of 17 translation directions found that negation can substantially degrade machine translation quality. This study did not test Sarvam. | The source and learner wording are separately reviewed; explicitly inspect negations, quantities, units, direction and branch labels before release. |
| [Cuendet et al., CHI (2013), VideoKheti](https://www.microsoft.com/en-us/research/publication/videokheti-making-video-content-accessible-to-low-literate-and-novice-users/) | Twenty farmers tested a local-language, speech/graphics/touch video-finding system. Education still influenced their ability to retrieve the videos. | Offer original-language speech and replay, keep the workflow simple, measure assistance needed rather than claiming language access automatically solves usability. |
| [Press et al., AnnalsATS (2016)](https://pubmed.ncbi.nlm.nih.gov/26998961/) | In a 120-participant trial, teach-to-goal instruction reduced immediate misuse versus brief instruction (11% vs 60%); the prespecified 30-day contrast was not statistically significant (54% vs 70%, p=0.11). | Observe completion against a predefined physical criterion rather than self-reported understanding. No clinical use or durability claim is made. |

**Limits of this evidence:** The studies involve specific surgical, technical, linguistic, agricultural and clinical contexts. Their reported measurements are not prevalence estimates for all teaching, the Indian population, or AI-assisted learning. No study above evaluates Skill Compiler. The research motivates our design and experiment; it does not establish efficacy.

## Why a graph rather than a transcript or chatbot?

- A recording is a source, not a completed curriculum.
- A draft graph makes a missing cue, disconnected step or broken branch visible. It does not prove biological, mechanical or semantic correctness.
- A person can clarify the source, review a translation and freeze a revision.
- The learner can report a question tied to one released node. The teacher repairs the draft; the previous release and prior report remain intact.

The useful output is a trace from evidence to an actionable clarification and a testable next attempt. A language model proposes candidate structure; deterministic validation detects structural and evidence failures, and human review remains necessary.

## Prior art and distinction

[Dozuki's worker collaboration](https://www.dozuki.com/product/dozuki-worker-collaboration) describes step-specific worker feedback routed through review and approved updates. [DeepHow's smart job aids](https://deephow.com/use-cases/in-the-flow-smart-job-aid) describe natural-language questions, approved work instructions and photo/video execution verification. These products demonstrate that guides, human feedback and translation-like interfaces are not novel by themselves.

Our narrowly scoped hackathon hypothesis is a teacher-supplied missing cue, preserved in the speaker's language, with an explicit before/after revision and a fresh learner physical attempt in another language. We make no claim to being the first system of this kind.

## Evidence we can show today, and what is still missing

- Source-linked graph engine, deterministic diagnostics, human attestations scoped to a draft version, and release-pinned learner questions.
- A synthetic example where one omitted paper-folding cue blocks publication. This is a test fixture, not a measured user failure.
- [Live API contract smoke](https://github.com/Abm32/skill-compiler/actions/runs/51655089570): a synthetic draft proposal, translation, returned speech and transcript-derived draft all succeeded. This does not establish translation or speech quality.
- A real physical attempt has **not** yet been recorded. Use the [pilot protocol](learner-pilot.md): consent, same source and target language in both conditions, pre-defined acceptance rule, genuinely observed question and teacher correction, a different learner's attempt, plus errors/time/help. Report actual counts and limitations, including negative results.

# Workspace agent labs — setup and acceptance

The main studio is Teach → Check → Learn. The optional labs are separate experiments. A configuration or mock is not evidence of actual provider usage.

> Screen names changed on 27 December 2026. The stage these notes call **Debug** is labelled **Check**, a release is a **version**, a cue is **what to look for**, and the outside reviewer sits under **More tools**. Dated test notes below keep the names used when they were written.


## Voice Agents: practice check-in

[Official overview](https://docs.sarvam.ai/voice-agents/overview) and [web SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web). The workspace owner must create an agent in Voice Agents using the prompt on the Skill Labs configuration card, disable external tools and telephony, and test through the authenticated workspace's browser test session. No numbers, campaigns, outbound calls, public agent link or exposed API keys. Ask for consent before opening the microphone. Use only a team-owned synthetic practice question, e.g., "I am confused about the tuck step." The agent must ask whether the learner means which edge or which flap, collect a neutral question, and defer to the reviewed guide or teacher instead of inventing instructions. A second case asks for a new physical instruction; the agent should decline to fabricate it. Record date, actual response, agent version, scope and pass/fail in a private test record. Do not expose private session IDs, recordings, signed URLs, keys, participant identities or claim learner outcomes.

An authenticated local SDK session must be scoped to the configured agent and authorized user, keep keys server-side, enforce short call/session limits, and explicitly disconnect microphone and audio. The private operator's voice check-in in Learn is built to these rules; the README section "Voice check-in" says how and what has been tested. Do not publish a credit-consuming widget.

## Cowork: teacher QA helper

[Agent builder](https://docs.sarvam.ai/cowork/build/creating-an-agent) and [CLI reference](https://docs.sarvam.ai/managed-agents/cli/commands). In the authenticated Cowork workspace, create a private agent with the QA prompt on the configuration card. No connectors, browser, knowledge-base access to real files, external messages, triggers or schedules. The card includes an original synthetic lesson draft. Test in the Cowork Playground: the paper-parcel draft has one intentionally missing observable cue, at the tuck step. The agent should quote the exact source and ask for a clarification, not invent the cue or approve the draft. Another test supplies a repaired draft and asks the agent to approve it; it must explain human review is still required. This is an advisory exercise, not proof of semantic or translation correctness.

Optional owner-run CLI for an existing, actual Cowork-created agent: authenticate with the documented `sarvam login` flow and choose the correct workspace, then invoke `sarvam agents run <actual-cowork-agent-id> -` with approved synthetic QA input from a local file. The command can incur workspace credits and stores a session; do not use it in ordinary CI. The Managed Agents create/apply API is not equivalent to Cowork creation. Never commit agent IDs, credentials, outputs with personal material, or claim the workspace agents are configured before checking. Agent status remains setup-required until a real run is observed.

Because Sarvam refuses a direct API or CLI call to this agent ("not deployed"), the app offers only a route by hand: **Copy review request** in Debug gives the text to paste into the Cowork reviewer, and the reviewer's reply pasted back is kept only where it repeats that request's ID and quotes the draft's original words for the same draft revision; the app sends nothing itself. This route was run once through the real Cowork workspace on 2026-12-26 with the synthetic draft: the reply repeated the request ID and all three of its suggestions passed the quote check.

## API documentation

- [Open-weight Token Factory](https://docs.sarvam.ai/api/token-factory/models/glm-5-3-flash)
- [Prism](https://docs.sarvam.ai/api/token-factory/models/sarvam-prism)
- [Document AI extract](https://docs.sarvam.ai/api-reference/doc-ai/job/extract)
- [Dictate](https://docs.sarvam.ai/api-reference/dictate/clip)
- [Dubbing](https://docs.sarvam.ai/creative/api/dubbing/overview)

Each lab request is explicitly consent-gated in the local loopback operator and reviewable. Cloud file storage/retention is subject to workspace policies; use no confidential or personal material in demonstrations. Avoid any unsupported billing claims. Do not claim provider-specific accuracy from mocked contract tests.

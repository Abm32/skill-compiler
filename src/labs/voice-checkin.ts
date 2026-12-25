import {maxReportChars} from "../project.ts";

// Pure and browser-safe: what a screen needs to open a voice check-in through the local operator.
// The signed-address request itself lives in voice-checkin-address.ts.

/** Give this to the voice SDK as `baseUrl`, with an empty `apiKey`. The operator adds the real key. */
export const voiceCheckinBaseUrl = "/api/operator/voice/";
/** Send this through the SDK's `customHeaders` only after the learner has agreed to a voice session. */
export const voiceCheckinConsentHeader = "X-Skill-Consent";
export const voiceCheckinConsent = "voice-checkin";
/**
 * The screen must end a session after this long. The operator hands out a signed address and
 * cannot end the session itself, so this limit is enforced only in the browser.
 */
export const voiceCheckinMaxSessionMs = 90_000;
/** Reported as `voiceCheckin` by GET /api/operator/status and /api/operator/lab-status. */
export type VoiceCheckinAvailability = "available"|"not_configured"|"refused";

/**
 * The learner's own words from a session transcript, ready to confirm as a stuck report. The
 * agent's lines are never included. Returns "" when the learner said nothing usable.
 */
export function learnerWordsFromTranscript(messages:readonly {role:string; content:unknown}[]):string {
  return messages.flatMap(message=>message.role==="user"&&typeof message.content==="string"?[message.content]:[])
    .join(" ").replace(/[\p{Cc}\s]+/gu," ").trim()
    // Cut on the report limit without leaving half of a surrogate pair.
    .slice(0,maxReportChars).replace(/[\uD800-\uDBFF]$/u,"").trim();
}

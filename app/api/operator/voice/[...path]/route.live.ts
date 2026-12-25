import { refuseVoiceCheckin } from "../../../../../src/hosted-operator";

// Only built when SKILL_COMPILER_LIVE=1. The voice SDK's signed-address path is answered with a
// refusal here: a hosted deployment has no voice proxy and holds no Voice Agents key.
export function GET(): Response {
  return refuseVoiceCheckin();
}

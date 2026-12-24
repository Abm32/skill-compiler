import { OperatorError, Sarvam } from "../src/sarvam.ts";
import { createProject, editCue, exampleCorrection, exportRelease, publish, reviewDraft } from "../src/project.ts";

// Manual, trusted-branch-only live test. Synthetic lesson only. Never print the key,
// transcript, model output, audio, or raw provider response. No artifacts.
async function smoke() {
  const key = process.env.SARVAM_API_KEY;
  if (!key) throw new Error("SARVAM_API_KEY is not configured");
  const sarvam = new Sarvam(key);
  const graph = await sarvam.draft({
    transcript: "ഒരു ചതുരക്കടലാസ് വയ്ക്കുക.\nകടലാസിന്റെ മൂല നടുവിലേക്ക് മടക്കുക.\nമടക്ക് പരിശോധിക്കുക.",
    sourceLanguage: "ml-IN", targetLanguage: "en-IN",
  });
  if (!graph.graph.nodes.length || graph.graph.nodes.some(n => !n.translation.trim())) {
    throw new Error("Draft or translation incomplete");
  }
  console.log("PASS: Sarvam 105B proposal and Sarvam Translate returned a source-linked draft (human review still required).");
  const c = exampleCorrection;
  const repaired = editCue(createProject(), c.nodeId, c.sourceCue, c.learnerCue);
  const reviewed = publish(reviewDraft(reviewDraft(repaired, "source"), "translation"));
  const wav = await sarvam.speak(JSON.parse(exportRelease(reviewed, 1)), "start");
  if (!wav.length) throw new Error("TTS produced no audio");
  console.log("PASS: Bulbul returned nonempty WAV from the reviewed synthetic release.");
  const roundtrip = await sarvam.draft({clip: new Uint8Array(wav),sourceLanguage:"en-IN",targetLanguage:"en-IN"});
  if (!roundtrip.graph.segments.length) throw new Error("Speech roundtrip had no transcript");
  console.log("PASS: Saaras roundtrip returned a transcript-derived draft.");
}
smoke().catch(error => {
  // OperatorError messages are restricted to bounded descriptions. Do not include any raw provider data.
  console.error("Live smoke test failed:", error instanceof OperatorError ? error.message : "unknown error");
  process.exitCode = 1;
});

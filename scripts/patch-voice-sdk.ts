// @sarvam/voice-agents-sdk 0.0.42 has no logging switch. It prints each session's signed address and every
// transcript line to the browser console. This removes exactly those statements from the installed package.
// It runs after every install (the "postinstall" script) with plain Node, so it uses erasable types only.
// It fails, and so fails the install, when the SDK version or any of the statements is not what is listed here.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const patchedSdkVersion = "0.0.42";
/** File, what the statement would print, the exact statement, and how often an untouched file has it. */
export const removedStatements: [file: string, prints: string, statement: string, count: number][] = [
  ["dist/modules/socket-manager.js", "signed address", 'console.log("[SDK] Got signed URL:", signedUrl);', 1],
  ["dist/modules/socket-manager.js", "final address", 'console.log("[SDK] Final WebSocket URL:", wsUrl);', 1],
  // The error event's target is the socket, whose url is the signed address.
  ["dist/modules/socket-manager.js", "socket error event", 'console.error("WebSocket error:", error);', 2],
  ["dist/modules/socket-manager.js", "message body", 'console.error("Raw message:", message);', 1],
  // Every transcript line arrives as a message type this function does not list.
  ["dist/utils/message.js", "message type", "console.warn(`[SDK] Unknown server message type: ${data.type}`);", 1],
  ["dist/utils/message.js", "transcript line", 'console.warn("[SDK] Full message:", JSON.stringify(data, null, 2));', 1],
];
export const marker = (prints: string) => "/* skill-compiler removed a log statement here (" + prints + "): scripts/patch-voice-sdk.ts */";
const count = (text: string, part: string) => text.split(part).length - 1;

/** Returns how many statements this call removed: 0 when the package was already patched. */
export function patchVoiceSdk(root: string): number {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
  if (version !== patchedSdkVersion) {
    throw new Error("scripts/patch-voice-sdk.ts was written for @sarvam/voice-agents-sdk " + patchedSdkVersion + " but " + String(version) + " is installed. Read the new version's console statements and update the list before using it.");
  }
  let removed = 0;
  for (const [file, prints, statement, expected] of removedStatements) {
    const path = join(root, file), text = readFileSync(path, "utf8");
    const found = count(text, statement);
    if (found === 0 && count(text, marker(prints)) === expected) continue;
    if (found !== expected || text.includes(marker(prints))) {
      throw new Error("scripts/patch-voice-sdk.ts expected " + expected + " of `" + statement + "` in " + file + " and found " + found + ". The package is not the one this patch was written for.");
    }
    writeFileSync(path, text.replaceAll(statement, marker(prints)));
    removed += found;
  }
  return removed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const removed = patchVoiceSdk(resolve(dirname(fileURLToPath(import.meta.url)), "../node_modules/@sarvam/voice-agents-sdk"));
  console.log(removed ? "Voice SDK: removed " + removed + " log statements that print session addresses or transcripts." : "Voice SDK: log statements already removed.");
}

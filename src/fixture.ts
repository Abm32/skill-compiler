import type { Graph, Step } from "./graph.ts";
import { practiceTranslations } from "./fixture-translations.ts";
import { isStudioLanguage, type StudioLanguage } from "./languages.ts";

export const exampleCorrection = {
  nodeId: "tuck",
  sourceCue: "മേൽമൂല താഴത്തെ മടക്കിന്റെ തുറന്ന അരികിനടിയിൽ തിരുകുക.",
  learnerCue: "Tuck the top point under the open edge of the lower flap.",
};

type ExampleStep = {
  id: string;
  kind: Step["kind"];
  original: string;
  english: string;
  sourceCue?: string;
  learnerCue?: string;
};

const paperParcel: ExampleStep[] = [
  {
    id: "start", kind: "start",
    original: "ഒരു ചതുരക്കടലാസ് ഒരു മൂല മുകളിലേക്ക് വരുന്ന വിധം വയ്ക്കുക.",
    english: "Lay a square sheet of paper down with one corner pointing up.",
  },
  {
    id: "fold", kind: "action",
    original: "ഇടത്തെയും വലത്തെയും മൂലകൾ നടുവിലേക്ക് മടക്കുക. താഴത്തെ മൂല മുകളിലേക്ക് മടക്കുക.",
    english: "Fold the left and right corners into the middle. Fold the bottom corner up.",
    sourceCue: "താഴത്തെ മടക്ക് വശങ്ങളിലെ രണ്ട് മടക്കുകൾക്കും മുകളിൽ വരണം.",
    learnerCue: "The lower flap should lie on top of both side folds.",
  },
  {
    id: "tuck", kind: "action",
    original: "മേൽമൂല താഴേക്ക് മടക്കി അതിനടിയിൽ തിരുകുക.",
    english: "Fold the top point down and tuck it underneath.",
  },
  {
    id: "check", kind: "choice",
    original: "മേൽമൂല പുറത്തു കാണുന്നുണ്ടെങ്കിൽ വീണ്ടും തിരുകുക. കാണുന്നില്ലെങ്കിൽ പൊതി ഉയർത്തുക.",
    english: "Look for the top point. Tuck it again if it shows, or lift the parcel if it is hidden.",
    sourceCue: "മേൽമൂല പുറത്തു കാണുന്നുണ്ടോ എന്ന് നോക്കുക.",
    learnerCue: "Check whether the tip of the top flap is visible.",
  },
  {
    id: "retuck", kind: "action",
    original: "താഴത്തെ മടക്ക് പതുക്കെ ഉയർത്തി മേൽമൂല കുറച്ചുകൂടി അകത്തേക്ക് തിരുകുക.",
    english: "Lift the lower flap slightly and tuck the top point farther in.",
    sourceCue: "മേൽമൂല പുറത്തു കാണരുത്.",
    learnerCue: "The tip should no longer be visible.",
  },
  {
    id: "finish", kind: "finish",
    original: "ഒഴിഞ്ഞ പൊതി അഞ്ച് സെക്കൻഡ് ഉയർത്തിപ്പിടിച്ച് മടക്കുകൾ തുറക്കുന്നുണ്ടോ എന്ന് നോക്കുക.",
    english: "Lift the empty parcel for five seconds and check whether the folds open.",
  },
];

export function exampleCorrectionFor(targetLanguage: string) {
  if (!isStudioLanguage(targetLanguage)) return undefined;
  const learnerCue = targetLanguage === "en-IN" ? exampleCorrection.learnerCue
    : targetLanguage === "ml-IN" ? exampleCorrection.sourceCue
    : practiceTranslations[targetLanguage].correction;
  return { ...exampleCorrection, learnerCue };
}

export function paperParcelDraft(targetLanguage: StudioLanguage = "en-IN"): Graph {
  const translated = targetLanguage === "en-IN" || targetLanguage === "ml-IN" ? undefined
    : practiceTranslations[targetLanguage];
  const title = translated?.title ?? (targetLanguage === "ml-IN"
    ? "ഒഴിഞ്ഞ കടലാസ് പൊതി മടക്കുക" : "Fold an empty paper parcel");
  const localizedCue = translated ? { fold: translated.cues[0], check: translated.cues[1], retuck: translated.cues[2] } : undefined;
  const branches = translated?.branches ?? (targetLanguage === "ml-IN"
    ? ["മേൽമൂല പുറത്തു കാണുന്നു", "മേൽമൂല പുറത്തു കാണുന്നില്ല"]
    : ["The top point is visible", "The top point is hidden"]);
  const segments = paperParcel.map(({ id, original, sourceCue }) => ({
    id: `source-${id}`,
    text: [original, sourceCue].filter(Boolean).join(" "),
  }));
  const nodes = paperParcel.map(({ id, kind, original, english, sourceCue, learnerCue }, index) => ({
    id, kind, instruction: original,
    translation: translated?.steps[index] ?? (targetLanguage === "ml-IN" ? original : english),
    cue: localizedCue ? localizedCue[id as keyof typeof localizedCue] ?? ""
      : (targetLanguage === "ml-IN" ? sourceCue : learnerCue) ?? "",
    anchor: { segmentId: `source-${id}`, quote: original },
    ...(sourceCue ? { cueAnchor: { segmentId: `source-${id}`, quote: sourceCue } } : {}),
  }));
  return {
    title, sourceLanguage: "ml-IN", targetLanguage,
    segments, nodes,
    edges: [
      { from: "start", to: "fold", label: "" },
      { from: "fold", to: "tuck", label: "" },
      { from: "tuck", to: "check", label: "" },
      { from: "check", to: "retuck", label: branches[0]! },
      { from: "check", to: "finish", label: branches[1]! },
      { from: "retuck", to: "finish", label: "" },
    ],
  };
}

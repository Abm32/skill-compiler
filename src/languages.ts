// Common speech/translation coverage of the existing Sarvam operator.
// This is a capability list, not a claim of validated recognition or translation accuracy.
export const studioLanguages = [
  { code: "en-IN", name: "English", native: "English" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી" },
  { code: "hi-IN", name: "Hindi", native: "हिन्दी" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം" },
  { code: "mr-IN", name: "Marathi", native: "मराठी" },
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు" },
] as const;
export type StudioLanguage = typeof studioLanguages[number]["code"];

export function isStudioLanguage(code: string): code is StudioLanguage {
  return studioLanguages.some(language => language.code === code);
}

// Sarvam's Odia API uses od-IN, while browsers and assistive technologies
// use the registered BCP-47 language subtag or-IN. Keep the API code in graphs.
export function htmlLanguageTag(code: string) {
  return code === "od-IN" ? "or-IN" : code;
}

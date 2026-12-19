const LEGACY_COPY_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\bbot stopped after reaching the \d+-trade limit\b/gi, "bot stopped"],
  [/\bpaper server connected\b/gi, "trading server connected"],
  [/\bpaper account simulation\b/gi, "account activity"],
  [/\bpaper account preview\b/gi, "account preview"],
  [/\bpaper account\b/gi, "account"],
  [/\bpaper[- ]trading\b/gi, "trading"],
  [/\bpaper trades?\b/gi, "trades"],
  [/\bpaper cycles\b/gi, "cycles"],
  [/\bpaper bot\b/gi, "bot"],
  [/\bpaper mode only\b/gi, "bot status"],
  [/\bpaper deposits?\b/gi, "account deposit"],
  [/\bpaper withdrawals?\b/gi, "account withdrawal"],
  [/\bpaper funds\b/gi, "account funds"],
  [/\bpaper preview\b/gi, "account preview"],
  [/\bpaper-only\b/gi, "account-based"],
  [/\bsimulated prices?\b/gi, "indicative prices"],
  [/\bsimulated quotes?\b/gi, "non-live quotes"],
  [/\bsimulated exits?\b/gi, "trade outcomes"],
  [/\bsimulated close\b/gi, "close"],
  [/\bsimulated p\/l\b/gi, "current P/L"],
  [/\bsimulated trading\b/gi, "trading"],
  [/\bsimulation\b/gi, "model"],
  [/\bsimulated\b/gi, "indicative"],
  [/\bpaper\b/gi, ""],
];

export function cleanLegacyDisplayCopy(text: string): string {
  let cleanText = text;
  for (const [pattern, replacement] of LEGACY_COPY_REPLACEMENTS) {
    cleanText = cleanText.replace(pattern, (match) =>
      match[0] === match[0].toUpperCase()
        ? replacement[0].toUpperCase() + replacement.slice(1)
        : replacement,
    );
  }
  return cleanText.replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

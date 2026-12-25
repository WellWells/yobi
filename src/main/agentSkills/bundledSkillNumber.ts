export function isBundledSkillVersion(version: string): boolean {
  return /^[1-9]\d*$/.test(version) && Number.isSafeInteger(Number(version));
}

export function bundledSkillNumber(name: string, version: string): number | undefined {
  if (isBundledSkillVersion(version)) return Number(version);
  if (version === '1.0.0') return 1;
  if (name === 'ai-usage' && version === '1.0.1') return 2;
  if (name === 'taiwan-price-compare' && version === '1.1.0') return 2;
  if (name === 'movie-guide' && version === '1.1.0') return 1;
  return undefined;
}

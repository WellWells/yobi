export function withVideoSlots(template: string): string {
  const missing = [
    template.includes('{{url}}') ? '' : '{{url}}',
    template.includes('{{transcript}}') ? '' : '---\n{{transcript}}\n---',
  ].filter(Boolean);
  return missing.length ? [template.trimEnd(), ...missing].filter(Boolean).join('\n\n') : template;
}

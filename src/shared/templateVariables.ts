export function extractTemplateVariables(template: string): string[] {
  const vars = new Set<string>();
  const matches = template.matchAll(/\{\{([^}]+)\}\}/g);
  for (const match of matches) {
    const varName = match[1]?.trim();
    if (varName) vars.add(varName);
  }
  return [...vars];
}

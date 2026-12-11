export function extractTemplateVariables(template: string): string[] {
  const vars = new Set<string>();
  const matches = template.matchAll(/\{\{([^}]+)\}\}/g);
  for (const match of matches) {
    const varName = match[1]?.trim();
    if (varName) vars.add(varName);
  }
  return [...vars];
}

const OWN_VARIABLE_ROOTS = new Set(['timestamp', 'flow', 'var']);

export function outsideShellVariables(command: string | undefined): string[] {
  return extractTemplateVariables(command ?? '').filter((name) => !OWN_VARIABLE_ROOTS.has(name.split('.')[0]!.trim()));
}

export function byokModelLabel(model: string): string {
  return model.trim().replace(/^models\//, '');
}

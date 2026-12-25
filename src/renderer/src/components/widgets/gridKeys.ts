export type GridMove = { by: number } | { page: number };

export function gridMove(key: string, index: number, columns: number, shift = false): GridMove | null {
  const column = index % columns;
  switch (key) {
    case 'ArrowLeft': return { by: -1 };
    case 'ArrowRight': return { by: 1 };
    case 'ArrowUp': return { by: -columns };
    case 'ArrowDown': return { by: columns };
    case 'Home': return { by: -column };
    case 'End': return { by: columns - 1 - column };
    case 'PageUp': return { page: shift ? -12 : -1 };
    case 'PageDown': return { page: shift ? 12 : 1 };
    default: return null;
  }
}

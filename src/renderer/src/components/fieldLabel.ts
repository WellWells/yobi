import { createContext, use } from 'react';

export const FieldLabelContext = createContext<string | undefined>(undefined);

interface NamingProps {
  label?: unknown;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

export function fieldNameProps(labelId: string | undefined, props: NamingProps): { 'aria-labelledby'?: string } {
  if (!labelId) return {};
  if (props.label != null && props.label !== '') return {};
  if (props['aria-label'] || props['aria-labelledby']) return {};
  return { 'aria-labelledby': labelId };
}

export function useFieldName(props: NamingProps): { 'aria-labelledby'?: string } {
  return fieldNameProps(use(FieldLabelContext), props);
}

import type { SkillType } from '../types';

export type ParamKind =
  | { kind: 'text'; initial?: string }
  | { kind: 'integer'; min: number; max: number; fallback: number; unit?: 'ms' }
  | { kind: 'enum'; values: readonly string[]; fallback: string }
  | { kind: 'flag'; defaultOn?: true; afterReferences?: true }
  | { kind: 'multi'; values: readonly string[] };

export interface ParamDef {
  key: string;
  type: ParamKind;
  required?: boolean;
  model: string;
  labelKey: string;
  form?: { descKey?: string; placeholderKey?: string; options?: Readonly<Record<string, string>> };
}

export interface ActionIssue {
  key: string;
  code: string;
  problem: string;
}

export interface ActionDef {
  type: SkillType;
  params: readonly ParamDef[];
  formKeys?: readonly string[];
  retiredKeys?: readonly string[];
  builtinKeys?: readonly string[];
  check?: (config: Readonly<Record<string, string>>) => readonly ActionIssue[];
  formNoteKey?: string;
  outputs?: (config: Readonly<Record<string, string>>) => readonly string[];
}

export type ParamState = 'ok' | 'default' | 'low' | 'high' | 'bad' | 'reference';

export interface ParamRead<V> {
  raw: string;
  value: V;
  state: ParamState;
}

import type { LucideIcon } from 'lucide-react';
import type { FlowDefinition, SkillType } from '../../../../shared/types';
import type { Translate } from './templateParts';

export type TemplateCategory = 'hotkey' | 'file' | 'brief' | 'alert' | 'money' | 'follow' | 'chats' | 'command';

export type TemplateHue =
  | 'green' | 'red' | 'orange' | 'yellow' | 'blue' | 'cyan' | 'teal' | 'violet' | 'pink' | 'indigo';

export interface FlowTemplate {
  key: string;
  category: TemplateCategory;
  titleKey: string;
  descKey: string;
  primarySkill: SkillType;
  hue: TemplateHue;
  icon?: LucideIcon;
  command?: string;
  hotkey?: string;
  setupCount: number;
  build: (t: Translate, locale: string) => FlowDefinition;
}

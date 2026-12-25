import { Bell, Bot, Brain, ChartLine, Cpu, DatabaseBackup, ImageDown, Keyboard, Link, Palette, Plug, Puzzle, ShieldCheck, SlidersHorizontal, MonitorSmartphone, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Category } from './hooks/settingsSearch';

export const CATEGORY_ICON: Record<Category, LucideIcon> = {
  accounts: Cpu,
  ai: Sparkles,
  memory: Brain,
  connectors: Plug,
  skills: Puzzle,
  permissions: ShieldCheck,
  phone: MonitorSmartphone,
  bots: Bot,
  links: Link,
  general: SlidersHorizontal,
  appearance: Palette,
  notifications: Bell,
  export: ImageDown,
  shortcuts: Keyboard,
  stats: ChartLine,
  system: DatabaseBackup,
};

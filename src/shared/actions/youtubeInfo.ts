import type { ActionDef } from './types';

export const YOUTUBE_INFO_ACTION = {
  type: 'youtube_info',
  params: [
    {
      key: 'input',
      type: { kind: 'text' },
      required: true,
      model: 'the text to read, normally the command input, e.g. {{input}}',
      labelKey: 'flow.skill.youtube_info.input',
      form: { placeholderKey: 'flow.skill.youtube_info.input.placeholder' },
    },
    {
      key: 'destination',
      type: { kind: 'enum', values: ['auto', 'telegram', 'local'], fallback: 'auto' },
      model: '"auto" (default — Telegram when a Telegram bot command started the flow, otherwise this computer) | "telegram" | "local" — decides which sizes count as over what the Telegram bot can send',
      labelKey: 'flow.skill.ytdl.destination',
      form: {
        descKey: 'flow.skill.youtube_info.destination.desc',
        options: {
          auto: 'flow.skill.ytdl.destination.auto',
          telegram: 'flow.skill.ytdl.destination.telegram',
          local: 'flow.skill.ytdl.destination.local',
        },
      },
    },
    {
      key: 'emitFailFlag',
      type: { kind: 'flag', afterReferences: true },
      model: '"true"|"false" — on failure (not a supported video link, live video, page unreadable) set {{<outputKey>.isFailed}}=1 and continue instead of aborting',
      labelKey: 'flow.skill.browser.emitFailFlag',
      form: { descKey: 'flow.skill.youtube_info.emitFailFlag.hint' },
    },
  ],
  builtinKeys: ['progress', 'cover'],
  formNoteKey: 'flow.skill.youtube_info.hint',
} as const satisfies ActionDef;

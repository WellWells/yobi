import type { SkillType } from '../../../../shared/types';
import { useYtdlToolsStore } from '../../store/ytdlToolsStore';

const SKILL_ADD_HOOKS: Partial<Record<SkillType, () => void>> = {
  youtube_download: () => {
    void useYtdlToolsStore.getState().promptIfMissing().catch(() => {});
  },
};

export function runSkillAddHook(type: SkillType): void {
  SKILL_ADD_HOOKS[type]?.();
}

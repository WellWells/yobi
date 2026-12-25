import React from 'react';
import { Text } from '@mantine/core';
import type { SkillTokenCost } from '../../../../../../shared/agentSkills';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { formatTokenCount } from '../../../../../../shared/tokenEstimate';

export const SkillTokens: React.FC<{ tokens?: SkillTokenCost; t: (key: string) => string }> = ({ tokens, t }) => {
  if (!tokens) return null;
  return (
    <Text fz="var(--font-size-xs)" c="var(--text-muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
      {fillTemplate(t(tokens.listed > 0 ? 'settings.skills.tokens' : 'settings.skills.tokens.onlyNamed'), {
        listed: formatTokenCount(tokens.listed),
        loaded: formatTokenCount(tokens.loaded),
      })}
    </Text>
  );
};

import React from 'react';
import { Text, Tooltip } from '@mantine/core';
import { cachedInputShare, formatTokenCount, type TokenUsage } from '../../../../shared/tokenEstimate';
import { fillTemplate } from '../../../../shared/fillTemplate';

interface TokenUsageLabelProps {
  usage: TokenUsage;
  labelKey: string;
  t: (key: string) => string;
  detail?: string;
}

export const TokenUsageLabel: React.FC<TokenUsageLabelProps> = ({ usage, labelKey, t, detail }) => {
  const total = usage.input + usage.output;
  const share = cachedInputShare(usage);
  const text = fillTemplate(t(labelKey), { total: formatTokenCount(total) });
  const tooltip = [
    fillTemplate(t(usage.exact ? 'chat.tokens.tooltip.exact' : 'chat.tokens.tooltip.estimated'), { input: formatTokenCount(usage.input), output: formatTokenCount(usage.output) }),
    share > 0 && fillTemplate(t('chat.tokens.tooltip.cached'), { cached: formatTokenCount(usage.cached ?? 0) }),
    detail,
  ].filter(Boolean).join('\n\n');

  return (
    <Tooltip label={tooltip} position="top" maw={340} multiline>
      <Text
        fz="var(--font-size-sm)"
        c="dimmed"
        style={{ cursor: 'help', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
      >
        {`${usage.exact ? '' : '~'}${text}${share > 0 ? ` · ${fillTemplate(t('chat.tokens.cachedShare'), { share: String(share) })}` : ''}`}
      </Text>
    </Tooltip>
  );
};

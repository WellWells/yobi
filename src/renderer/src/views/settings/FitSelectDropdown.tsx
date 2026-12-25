import React from 'react';
import { Box, Text } from '@mantine/core';
import { useHandheld } from '../../hooks/useHandheld';
import { SelectDropdown } from '../../components/SelectDropdown';
import type { SelectDropdownProps } from '../../components/SelectDropdown';
import type { DistributiveOmit } from '../../components/a11y';

export const FIT_SELECT_CHROME_PX = 56;
export const FIT_SELECT_MAX_PX = 340;
export const FIT_SELECT_ICON_PX = 24;

function optionLabels(options: SelectDropdownProps['options']): string[] {
  return options.flatMap((option) => ('group' in option ? option.items.map((item) => item.label) : [option.label]));
}

export const FitSelectDropdown: React.FC<DistributiveOmit<SelectDropdownProps, 'style' | 'w'>> = (props) => {
  const handheld = useHandheld();
  if (handheld) return <SelectDropdown {...props} />;
  return (
  <Box style={{ display: 'grid', maxWidth: FIT_SELECT_MAX_PX, flexShrink: 0 }}>
    {}
    <SelectDropdown {...props} style={{ gridArea: '1 / 1', width: 0, minWidth: '100%' }} />
    {[...new Set(optionLabels(props.options))].map((label) => (
      <Text
        key={label}
        aria-hidden
        data-fit-select-sizer
        fz="var(--font-size-base)"
        style={{
          gridArea: '1 / 1',
          height: 0,
          overflow: 'hidden',
          visibility: 'hidden',
          whiteSpace: 'nowrap',
          paddingInlineEnd: FIT_SELECT_CHROME_PX + (props.leftSection ? FIT_SELECT_ICON_PX : 0),
        }}
      >
        {label}
      </Text>
    ))}
  </Box>
  );
};

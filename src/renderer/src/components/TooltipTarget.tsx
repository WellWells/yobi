import React, { cloneElement } from 'react';
import { Tooltip, type TooltipProps } from '@mantine/core';

type TooltipTargetProps = Pick<TooltipProps, 'label' | 'position' | 'disabled' | 'multiline' | 'maw' | 'openDelay' | 'withArrow'> & {
  children: React.ReactElement;
  ref?: React.Ref<HTMLElement>;
};

export function TooltipTarget({
  label, position, disabled, multiline, maw, openDelay, withArrow, children, ...targetProps
}: TooltipTargetProps): React.ReactElement {
  return (
    <Tooltip label={label} position={position} disabled={disabled} multiline={multiline} maw={maw} openDelay={openDelay} withArrow={withArrow}>
      {cloneElement(children, targetProps)}
    </Tooltip>
  );
}

import React from 'react';
import { ActionIcon, Box, Group, Text } from '@mantine/core';
import { Minus, Plus } from 'lucide-react';
import { AppTextInput } from '../../components/AppTextInput';
import { useHandheld } from '../../hooks/useHandheld';

interface Props {
  value: number;
  input: string;
  onInputChange: (text: string) => void;
  onCommit: (value: number) => void;
  min: number;
  max: number;
  unit: string;
  unitWidth?: number;
  range?: string;
  decreaseLabel: string;
  increaseLabel: string;
  error?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
}

export function stepperBase(input: string, value: number): number {
  const typed = input.trim();
  return /^\d+$/.test(typed) ? Number(typed) : value;
}

export const NumberStepper: React.FC<Props> = ({
  value, input, onInputChange, onCommit, min, max, unit, unitWidth = 30, range,
  decreaseLabel, increaseLabel, error, disabled, 'aria-label': ariaLabel,
}) => {
  const handheld = useHandheld();
  const box = (
    <Box pos="relative" w={120}>
      <AppTextInput
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        tone="body"
        numeric
        value={input}
        onChange={(e) => onInputChange(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={() => onCommit(stepperBase(input, value))}
        error={error}
        disabled={disabled}
        rightSection={
          <Text component="span" fz="var(--font-size-base)" c="dimmed">
            {unit}
          </Text>
        }
        rightSectionWidth={unitWidth}
      />
    </Box>
  );
  return (
    <Group gap={10} align="center" data-stepper="">
      {handheld && box}
      <ActionIcon
        variant="default"
        size={32}
        aria-label={decreaseLabel}
        onClick={() => onCommit(stepperBase(input, value) - 1)}
        disabled={disabled || value <= min}
      >
        <Minus size={14} />
      </ActionIcon>

      {!handheld && box}

      <ActionIcon
        variant="default"
        size={32}
        aria-label={increaseLabel}
        onClick={() => onCommit(stepperBase(input, value) + 1)}
        disabled={disabled || value >= max}
      >
        <Plus size={14} />
      </ActionIcon>

      {range && (
        <Text fz="var(--font-size-sm)" c="dimmed">
          {range}
        </Text>
      )}
    </Group>
  );
};

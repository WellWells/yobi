import React from 'react';
import { Group, Slider, Text } from '@mantine/core';
import {
  CAPTURE_MARGIN_MARKS, CAPTURE_MARGIN_STEP, MAX_CAPTURE_MARGIN, clampCaptureMargin,
} from '../../../../shared/types';
import { useHandheld } from '../../hooks/useHandheld';
import classes from './CaptureSlider.module.css';

interface Props {
  value: number;
  onChange: (value: number) => void;
  label: string;
  w?: number | string;
}

interface CaptureSliderProps extends Props {
  min: number;
  max: number;
  step: number;
  marks: readonly number[];
  format: (value: number) => string;
  markFormat?: (value: number) => string;
}

export const CaptureSlider: React.FC<CaptureSliderProps> = ({
  value, onChange, label, w, min, max, step, marks, format, markFormat = format,
}) => {
  const handheld = useHandheld();
  const slider = (
    <Slider
      {...(handheld ? { className: classes.slider } : { w, mb: 16 })}
      value={value}
      onChange={onChange}
      min={min}
      max={max}
      step={step}
      marks={marks.map((mark) => ({ value: mark, label: markFormat(mark) }))}
      label={handheld ? null : format}
      labelAlwaysOn={false}
      size="sm"
      color="brand"
      thumbLabel={label}
      thumbValueText={format}
      styles={{
        markLabel: { fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' },
        mark: { borderColor: 'var(--border)' },
        track: { '--slider-track-bg': 'var(--mantine-color-bg-tertiary)' } as React.CSSProperties,
      }}
    />
  );
  if (!handheld) return slider;
  return (
    <Group gap="sm" wrap="nowrap" data-fills="">
      {slider}
      <Text component="span" aria-hidden className={classes.value}>{format(value)}</Text>
    </Group>
  );
};

export const MarginSlider: React.FC<Props> = ({ value, ...props }) => (
  <CaptureSlider
    {...props}
    value={clampCaptureMargin(value)}
    min={0}
    max={MAX_CAPTURE_MARGIN}
    step={CAPTURE_MARGIN_STEP}
    marks={CAPTURE_MARGIN_MARKS}
    format={(current) => `${current} px`}
    markFormat={String}
  />
);

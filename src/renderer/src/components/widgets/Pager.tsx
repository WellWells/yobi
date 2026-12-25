import React, { useEffect, useRef } from 'react';
import { Box } from '@mantine/core';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { announce } from '../../store/announcerStore';
import { AppButton } from '../AppButton';
import styles from './widgets.module.css';

interface PagerEnd {
  label: string;
  go?: () => void;
}

export function Pager({ range, before, after, worded, children }: {
  range: string;
  before: PagerEnd;
  after: PagerEnd;
  worded?: boolean;
  children?: React.ReactNode;
}): React.ReactElement {
  const pressed = useRef(false);
  useEffect(() => {
    if (pressed.current) announce(range);
    pressed.current = false;
  }, [range]);

  const button = ({ label, go }: PagerEnd, forward: boolean): React.ReactElement => {
    const Arrow = forward ? ChevronRight : ChevronLeft;
    return (
      <AppButton
        className={styles.pagerButton}
        variant="subtle"
        color="gray"
        size="compact-sm"
        px={6}
        aria-label={label}
        aria-disabled={go ? undefined : true}
        data-no-press={go ? undefined : ''}
        onClick={go && (() => { pressed.current = true; go(); })}
      >
        {!forward && <Arrow size={16} aria-hidden />}
        <Box component="span" className={styles.pagerWords} px={4}>{label}</Box>
        {forward && <Arrow size={16} aria-hidden />}
      </AppButton>
    );
  };
  return (
    <Box className={styles.pager} data-worded={worded}>
      {button(before, false)}
      {children ?? <Box component="span" className={styles.pagerRange}>{range}</Box>}
      {button(after, true)}
    </Box>
  );
}

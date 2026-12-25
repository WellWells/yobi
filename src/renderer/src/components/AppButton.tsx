import React from 'react';
import { Button, Loader, type ButtonProps, type ElementProps } from '@mantine/core';

type AppButtonProps = ButtonProps & ElementProps<'button', keyof ButtonProps>;

export const AppButton = React.forwardRef<HTMLButtonElement, AppButtonProps>(({
  loading,
  leftSection,
  disabled,
  ...props
}, ref) => {
  const danger = props.color === 'red' ? '' : undefined;
  if (loading) {
    return (
      <Button
        ref={ref}
        data-danger={danger}
        {...props}
        leftSection={<Loader size={14} color="var(--button-color)" />}
        disabled
      />
    );
  }

  return (
    <Button
      ref={ref}
      data-danger={danger}
      {...props}
      leftSection={leftSection}
      disabled={disabled}
    />
  );
});

AppButton.displayName = 'AppButton';

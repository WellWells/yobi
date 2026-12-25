import React, { useRef } from 'react';
import { Modal, Button, Group, Text } from '@mantine/core';
import { Z_MODAL } from '../config/zLayers';
import { useBackCloses } from '../hooks/useBackCloses';

interface WebDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmText: string;
  cancelText: string;
  danger?: boolean;
  zIndex?: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export const WebDialog: React.FC<WebDialogProps> = ({
  open,
  danger = false,
  zIndex = Z_MODAL,
  onConfirm,
  onCancel,
  ...words
}) => {
  useBackCloses(open, onCancel);
  const said = useRef(words);
  if (open) said.current = words;
  const { title, description, confirmText, cancelText } = said.current;
  return (
    <Modal
      opened={open}
      onClose={onCancel}
      title={title}
      centered
      size="md"
      zIndex={zIndex}
      styles={{
        content: {
          background: 'var(--bg-secondary)',
          border: `1px solid ${danger ? 'color-mix(in srgb, var(--mantine-color-error) 50%, transparent)' : 'var(--border)'}`,
          borderRadius: 'var(--radius-lg)',
        },
        header: {
          background: 'var(--bg-secondary)',
          fontWeight: 700,
          fontSize: 'var(--font-size-xl)',
          color: 'var(--text-primary)',
        },
        body: {
          background: 'var(--bg-secondary)',
        },
      }}
    >
      <Text fz="var(--font-size-sm)" c="var(--text-secondary)" style={{ lineHeight: 1.6, marginBottom: 14 }}>
        {description}
      </Text>
      <Group justify="flex-end" gap={8}>
        {}
        <Button
          variant="default"
          onClick={onCancel}
          data-dialog-action="cancel"
          data-autofocus={danger || undefined}
          autoFocus={danger}
        >
          {cancelText}
        </Button>
        <Button
          variant="filled"
          color={danger ? 'red' : undefined}
          onClick={onConfirm}
          data-dialog-action="confirm"
          data-autofocus={!danger || undefined}
          autoFocus={!danger}
        >
          {confirmText}
        </Button>
      </Group>
    </Modal>
  );
};


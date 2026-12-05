import React from 'react';
import { Group, Input } from '@mantine/core';

export const FieldLabelRow: React.FC<{ htmlFor: string; label: string; children?: React.ReactNode }> = ({ htmlFor, label, children }) => (
  <Group justify="space-between" align="flex-end" wrap="nowrap" mb={-4}>
    <Input.Label htmlFor={htmlFor}>{label}</Input.Label>
    {children}
  </Group>
);

import React from 'react';
import { SimpleGrid } from '@mantine/core';

export const FIELD_PAIR_FROM = '640px';

export const FieldPair: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SimpleGrid type="container" cols={{ base: 1, [FIELD_PAIR_FROM]: 2 }} spacing="xs" verticalSpacing="xs">
    {children}
  </SimpleGrid>
);

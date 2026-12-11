import React from 'react';
import { Box } from '@mantine/core';

export const PlainText: React.FC<{ children: string }> = ({ children }) => (
  <Box style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{children}</Box>
);

interface MarkdownBoundaryProps {
  source: string;
  children: React.ReactNode;
}

export class MarkdownBoundary extends React.Component<MarkdownBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidUpdate(previous: MarkdownBoundaryProps): void {
    if (this.state.failed && previous.source !== this.props.source) this.setState({ failed: false });
  }

  override render(): React.ReactNode {
    return this.state.failed ? <PlainText>{this.props.source}</PlainText> : this.props.children;
  }
}

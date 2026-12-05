import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { AppModal } from '../../components/AppModal';
import type { FlowTemplate } from './examples';
import { FlowTemplateGallery } from './FlowTemplateGallery';
import { Z_MODAL } from '../../config/zLayers';

interface FlowTemplatesModalProps {
  open: boolean;
  t: (key: string) => string;
  onClose: () => void;
  onPick: (template: FlowTemplate) => void;
  onBlank: () => void;
  onGenerate: (seed: string) => void;
  escapeDisabled?: boolean;
}

export const FlowTemplatesModal: React.FC<FlowTemplatesModalProps> = ({
  open, t, onClose, onPick, onBlank, onGenerate, escapeDisabled = false,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  return (
    <AppModal
      opened={open}
      onClose={onClose}
      title={t('flow.newFlow')}
      icon={<Plus size={16} />}
      size="min(54rem, 90vw)"
      yOffset="8dvh"
      zIndex={Z_MODAL}
      closeOnEscape={!escapeDisabled}
    >
      <FlowTemplateGallery
        t={t}
        query={query}
        onQueryChange={setQuery}
        onPick={onPick}
        onBlank={onBlank}
        onGenerate={onGenerate}
      />
    </AppModal>
  );
};

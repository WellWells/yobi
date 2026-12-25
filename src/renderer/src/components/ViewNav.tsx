import React, { useRef } from 'react';
import { Box, Group, Text, Tooltip, VisuallyHidden } from '@mantine/core';
import { MessageSquare, Workflow } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import type { MainView } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { useSecretHealthStore } from '../store/secretHealthStore';
import { useFlowStore } from '../store/useFlowStore';
import { useHandheld } from '../hooks/useHandheld';
import { useFlowIssues } from '../hooks/useFlowIssues';
import { hasAnyFlowIssue } from '../../../shared/flowIssues';
import { AppSegmentedControl } from './AppSegmentedControl';
import { SIDEBAR_ICON } from './PanelToolbar';
import { SettingsMenu } from './SettingsMenu';

type AlertTone = 'error' | 'warning';

export const SIDEBAR_EDGE = 6;
export const VIEW_SWITCH_GAP = 8;
export const RAIL_SEGMENT = 30;
export const SIDEBAR_FOOT_STYLE = { borderTop: '1px solid var(--mantine-color-default-border)', flexShrink: 0 } as const;

export function useSettingsAlert(): AlertTone | null {
  const secretsBroken = useSecretHealthStore((s) => s.failures.length > 0);
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  if (secretsBroken) return 'error';
  return hasUpdate ? 'warning' : null;
}

export const AlertDot: React.FC<{ tone: AlertTone }> = ({ tone }) => (
  <Box w={6} h={6} bg={`var(--mantine-color-${tone})`} style={{ borderRadius: '50%', flexShrink: 0 }} aria-hidden />
);

interface SwitchLabelProps {
  icon: React.ComponentType<{ size?: number }>;
  label: string;
  alert?: AlertTone;
  folded: boolean;
}

function SwitchLabel({ icon: Icon, label, alert, folded }: SwitchLabelProps) {
  if (folded) {
    return (
      <Tooltip label={label} position="right">
        <Box w={RAIL_SEGMENT} h={RAIL_SEGMENT} pos="relative" display="flex" style={{ alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={SIDEBAR_ICON} />
          <VisuallyHidden>{label}</VisuallyHidden>
          {alert && (
            <Box pos="absolute" top={3} right={3} style={{ pointerEvents: 'none' }}>
              <AlertDot tone={alert} />
            </Box>
          )}
        </Box>
      </Tooltip>
    );
  }
  return (
    <Group gap={6} justify="center" wrap="nowrap">
      <Icon size={SIDEBAR_ICON} />
      <Text component="span" fz="inherit" truncate>{label}</Text>
      {alert && <AlertDot tone={alert} />}
    </Group>
  );
}

const ViewSwitchControl: React.FC<{ folded: boolean }> = ({ folded }) => {
  const { onFlow, setView } = useAppStore(useShallow((s) => ({ onFlow: s.currentView === 'flow', setView: s.setView })));
  const t = useI18nStore((s) => s.t);
  const flowBroken = hasAnyFlowIssue(useFlowIssues());
  const handheld = useHandheld();
  const backToFlowHome = useRef(false);
  const value: MainView = onFlow ? 'flow' : 'chat';
  return (
    <AppSegmentedControl
      size={handheld ? 'md' : 'xs'}
      quiet
      orientation={folded ? 'vertical' : undefined}
      fullWidth={!folded}
      value={value}
      onChange={(next) => { if (next === 'chat' || next === 'flow') setView(next); }}
      options={[
        { value: 'chat', label: <SwitchLabel icon={MessageSquare} label={t('nav.chat')} folded={folded} /> },
        {
          value: 'flow',
          label: (
            <Box
              onMouseDown={() => { backToFlowHome.current = useAppStore.getState().currentView === 'flow'; }}
              onClick={() => {
                if (backToFlowHome.current) useFlowStore.getState().selectFlow(null);
                backToFlowHome.current = false;
              }}
            >
              <SwitchLabel icon={Workflow} label={t('nav.flow')} alert={flowBroken && value !== 'flow' ? 'warning' : undefined} folded={folded} />
            </Box>
          ),
        },
      ]}
    />
  );
};

export const ViewSwitch: React.FC = () => (
  <Box px={SIDEBAR_EDGE} pb={VIEW_SWITCH_GAP} style={{ flexShrink: 0 }}>
    <ViewSwitchControl folded={false} />
  </Box>
);

export const RailViewSwitch: React.FC = () => <ViewSwitchControl folded />;

export const SettingsFooter: React.FC = () => {
  const alert = useSettingsAlert();
  return (
    <Box px={SIDEBAR_EDGE} py={8} style={SIDEBAR_FOOT_STYLE}>
      <SettingsMenu variant="row" alertDot={alert ? <AlertDot tone={alert} /> : undefined} />
    </Box>
  );
};

export const RailSettings: React.FC = () => {
  const alert = useSettingsAlert();
  return (
    <Box pos="relative">
      <SettingsMenu variant="rail" />
      {alert && (
        <Box pos="absolute" top={5} right={5} style={{ pointerEvents: 'none' }}>
          <AlertDot tone={alert} />
        </Box>
      )}
    </Box>
  );
};

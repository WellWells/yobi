import React from 'react';
import { Stack } from '@mantine/core';
import { AtComputer } from '../../components';
import { ThunderbirdSetup } from './ThunderbirdSetup';
import { SiteSignInRow } from './SiteSignInRow';
import { NetflixBrowserRow } from './NetflixBrowserRow';
import {
  BUILTIN_CALENDAR_SERVER_ID, BUILTIN_MAIL_SERVER_ID, BUILTIN_PAGE_SERVER_ID, BUILTIN_PTT_SERVER_ID, BUILTIN_RAIL_SERVER_ID, BUILTIN_THUNDERBIRD_SERVER_ID,
  BUILTIN_OFFICE_SERVER_ID, BUILTIN_TRANSLATE_SERVER_ID, BUILTIN_TWCOMPANY_SERVER_ID, BUILTIN_TWLAW_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID, BUILTIN_TWSTOCK_SERVER_ID, BUILTIN_X_SERVER_ID, BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_MAPS_SERVER_ID, BUILTIN_YOBI_SERVER_ID, BUILTIN_YOUTUBE_SERVER_ID, OFFICE_TOOL_MISSING_ERROR, THUNDERBIRD_UNAVAILABLE_ERROR,
} from '../../../../../../shared/builtinConnectors';
import { MailAccountSetup } from './MailAccountSetup';
import { CalendarAccountSetup } from './CalendarAccountSetup';
import { RailKeySetup } from './RailKeySetup';
import { LineAccountsPanel } from './LineAccountsPanel';
import { ManagedToolSetup } from '../../../../components/managedTools/ManagedToolSetup';
import { SITE_CONNECTOR_ROWS, siteConnectorServerId } from '../../../../../../shared/siteConnectors';
import { BUILTIN_LINE_SERVER_ID } from '../../../../../../shared/types';

interface BuiltinSpec {
  id: string;
  title: string;
  description: string;
  toggleLabel: string;
  waitingError?: string;
  setup?: React.ReactNode;
  footer?: React.ReactNode;
  whenOn?: React.ReactNode;
}

export function builtinConnectorSpecs(
  t: (key: string) => string,
  mailboxesVersion: number,
  onMailboxesSaved: () => void,
): BuiltinSpec[] {
  return [
    {
      id: BUILTIN_LINE_SERVER_ID,
      title: t('settings.mcp.line.title'),
      description: t('settings.mcp.line.desc'),
      toggleLabel: t('settings.mcp.line.toggle'),
      whenOn: <LineAccountsPanel t={t} />,
    },
    {
      id: BUILTIN_THUNDERBIRD_SERVER_ID,
      title: t('settings.mcp.thunderbird.title'),
      description: t('settings.mcp.thunderbird.desc'),
      toggleLabel: t('settings.mcp.thunderbird.toggle'),
      waitingError: THUNDERBIRD_UNAVAILABLE_ERROR,
      setup: <ThunderbirdSetup t={t} />,
    },
    {
      id: BUILTIN_X_SERVER_ID,
      title: t('settings.mcp.x.title'),
      description: t('settings.mcp.x.desc'),
      toggleLabel: t('settings.mcp.x.toggle'),
      footer: <SiteSignInRow site="x" t={t} />,
    },
    {
      id: BUILTIN_RAIL_SERVER_ID,
      title: t('settings.mcp.rail.title'),
      description: t('settings.mcp.rail.desc'),
      toggleLabel: t('settings.mcp.rail.toggle'),
      footer: <RailKeySetup t={t} />,
    },
    {
      id: BUILTIN_PTT_SERVER_ID,
      title: t('settings.mcp.ptt.title'),
      description: t('settings.mcp.ptt.desc'),
      toggleLabel: t('settings.mcp.ptt.toggle'),
    },
    {
      id: BUILTIN_TWLAW_SERVER_ID,
      title: t('settings.mcp.twlaw.title'),
      description: t('settings.mcp.twlaw.desc'),
      toggleLabel: t('settings.mcp.twlaw.toggle'),
    },
    {
      id: BUILTIN_TWSTOCK_SERVER_ID,
      title: t('settings.mcp.twstock.title'),
      description: t('settings.mcp.twstock.desc'),
      toggleLabel: t('settings.mcp.twstock.toggle'),
    },
    {
      id: BUILTIN_TWLIFE_SERVER_ID,
      title: t('settings.mcp.twlife.title'),
      description: t('settings.mcp.twlife.desc'),
      toggleLabel: t('settings.mcp.twlife.toggle'),
    },
    {
      id: BUILTIN_TWCOMPANY_SERVER_ID,
      title: t('settings.mcp.twcompany.title'),
      description: t('settings.mcp.twcompany.desc'),
      toggleLabel: t('settings.mcp.twcompany.toggle'),
    },
    {
      id: BUILTIN_YAHOO_REALTIME_SERVER_ID,
      title: t('settings.mcp.yahooRealtime.title'),
      description: t('settings.mcp.yahooRealtime.desc'),
      toggleLabel: t('settings.mcp.yahooRealtime.toggle'),
    },
    {
      id: BUILTIN_LYRICS_SERVER_ID,
      title: t('settings.mcp.lyrics.title'),
      description: t('settings.mcp.lyrics.desc'),
      toggleLabel: t('settings.mcp.lyrics.toggle'),
    },
    {
      id: BUILTIN_MAPS_SERVER_ID,
      title: t('settings.mcp.maps.title'),
      description: t('settings.mcp.maps.desc'),
      toggleLabel: t('settings.mcp.maps.toggle'),
    },
    {
      id: BUILTIN_YOUTUBE_SERVER_ID,
      title: t('settings.mcp.youtube.title'),
      description: t('settings.mcp.youtube.desc'),
      toggleLabel: t('settings.mcp.youtube.toggle'),
    },
    {
      id: BUILTIN_TRANSLATE_SERVER_ID,
      title: t('settings.mcp.translate.title'),
      description: t('settings.mcp.translate.desc'),
      toggleLabel: t('settings.mcp.translate.toggle'),
    },
    {
      id: BUILTIN_YOBI_SERVER_ID,
      title: t('settings.mcp.yobi.title'),
      description: t('settings.mcp.yobi.desc'),
      toggleLabel: t('settings.mcp.yobi.toggle'),
    },
    {
      id: BUILTIN_PAGE_SERVER_ID,
      title: t('settings.mcp.page.title'),
      description: t('settings.mcp.page.desc'),
      toggleLabel: t('settings.mcp.page.toggle'),
    },
    {
      id: BUILTIN_MAIL_SERVER_ID,
      title: t('settings.mcp.mail.title'),
      description: t('settings.mcp.mail.desc'),
      toggleLabel: t('settings.mcp.mail.toggle'),
      footer: <MailAccountSetup t={t} onSaved={onMailboxesSaved} />,
    },
    {
      id: BUILTIN_CALENDAR_SERVER_ID,
      title: t('settings.mcp.calendar.title'),
      description: t('settings.mcp.calendar.desc'),
      toggleLabel: t('settings.mcp.calendar.toggle'),
      footer: <CalendarAccountSetup t={t} mailboxesVersion={mailboxesVersion} />,
    },
    {
      id: BUILTIN_OFFICE_SERVER_ID,
      title: t('settings.mcp.office.title'),
      description: t('settings.mcp.office.desc'),
      toggleLabel: t('settings.mcp.office.toggle'),
      waitingError: OFFICE_TOOL_MISSING_ERROR,
      whenOn: <ManagedToolSetup id="officecli" t={t} />,
    },
    ...SITE_CONNECTOR_ROWS.map((row) => ({
      id: siteConnectorServerId(row.site),
      title: t(row.keys.title),
      description: t(row.keys.desc),
      toggleLabel: t(row.keys.toggle),
      footer: 'signIn' in row
        ? <Stack gap={10}><AtComputer as="nothing"><NetflixBrowserRow t={t} /></AtComputer><SiteSignInRow site={row.site} t={t} /></Stack>
        : <SiteSignInRow site={row.site} t={t} />,
    })),
  ];
}

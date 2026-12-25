import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActionIcon, Anchor, Box, Loader, Text } from '@mantine/core';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import type { Map as MapLibre } from 'maplibre-gl';
import { themeDef } from '../../../../../shared/themes';
import { MAP_CREDITS, type PlaceWidget } from '../../../../../shared/widgets/place';
import { clipboardApi } from '../../../api/electronApi';
import { useHandheld } from '../../../hooks/useHandheld';
import { useThemeStore } from '../../../store/themeStore';
import { isMac } from '../../../utils/keyLabels';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { AppButton } from '../../AppButton';
import { StatusLine } from '../../StatusLine';
import { useWidgetZoom } from '../widgetZoom';
import { createPlaceMap, openingCamera, type MapCamera } from './mapRuntime';
import styles from './place.module.css';

const NEAR = '300px 0px';
const DRAW_TIMEOUT_MS = 20_000;
const STEP_MS = 200;
const SETTLE_MS = 150;
const moved = (a: MapCamera, b: MapCamera): boolean => Math.abs(a[0] - b[0]) > 1e-6 || Math.abs(a[1] - b[1]) > 1e-6 || Math.abs(a[2] - b[2]) > 0.01;

interface PlaceMapProps {
  widget: PlaceWidget & { at: [lat: number, lng: number] };
  camera?: MapCamera;
  onMove: (camera: MapCamera | undefined) => void;
  locale: string;
  t: (key: string) => string;
}

export function PlaceMap({ widget, camera, onMove, locale, t }: PlaceMapProps): React.ReactElement {
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<'reading' | 'drawn' | 'failed'>('reading');
  const [attempt, setAttempt] = useState(0);
  const dark = useThemeStore((s) => themeDef(s.theme).light !== true);
  const handheld = useHandheld();
  const home = openingCamera(widget);
  const key = isMac ? '⌘' : 'Ctrl';
  const latest = useRef({ camera, onMove, home, t });
  latest.current = { camera, onMove, home, t };
  const [lat, lng] = widget.at;

  useEffect(() => {
    if (!frame.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: NEAR });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = stage.current;
    if (!near || !container) return undefined;
    let gone = false;
    let made: MapLibre | null = null;
    setState('reading');
    const fail = (): void => {
      if (gone) return;
      setState('failed');
      setTimeout(() => { made?.remove(); made = null; map.current = null; });
    };
    const late = setTimeout(fail, DRAW_TIMEOUT_MS);
    let settling: ReturnType<typeof setTimeout> | undefined;
    const { t: say, camera: kept, home: opening } = latest.current;
    createPlaceMap({
      container, at: [lat, lng], camera: kept ?? opening, tone: dark ? 'dark' : 'light', locale,
      words: {
        name: fillTemplate(say('widget.place.map.name'), { name: widget.name }), keys: say('widget.place.map.keys'),
        windows: fillTemplate(say('widget.place.map.wheel'), { key: 'Ctrl' }), mac: fillTemplate(say('widget.place.map.wheel'), { key: '⌘' }), touch: say('widget.place.map.fingers'),
      },
    }).then((drawing) => {
      if (gone) { drawing.remove(); return; }
      made = drawing;
      map.current = drawing;
      let broken = false;
      drawing.on('error', () => { broken = true; });
      drawing.once('idle', () => {
        clearTimeout(late);
        if (broken && !drawing.queryRenderedFeatures().some((feature) => feature.source === 'openmaptiles')) fail();
        else if (!gone) setState('drawn');
      });
      drawing.on('moveend', () => {
        clearTimeout(settling);
        settling = setTimeout(() => {
          const { lat: y, lng: x } = drawing.getCenter();
          const at: MapCamera = [y, x, drawing.getZoom()];
          latest.current.onMove(moved(at, latest.current.home) ? at : undefined);
        }, SETTLE_MS);
      });
    }, fail);
    return () => {
      gone = true;
      clearTimeout(late);
      clearTimeout(settling);
      made?.remove();
      map.current = null;
    };
  }, [near, dark, locale, lat, lng, widget.name, attempt]);

  const zoomBy = (factor: number, pointer?: { clientX: number; clientY: number }): void => {
    const drawing = map.current;
    if (!drawing) return;
    const box = drawing.getContainer().getBoundingClientRect();
    const scale = box.width / (drawing.getContainer().clientWidth || box.width || 1);
    const around = pointer && drawing.unproject([(pointer.clientX - box.left) / scale, (pointer.clientY - box.top) / scale]);
    drawing.easeTo({ zoom: drawing.getZoom() + Math.log2(factor), duration: around ? 0 : STEP_MS, ...(around ? { around } : {}) });
  };
  useWidgetZoom(frame, (factor, pointer) => { zoomBy(factor, pointer); return true; });

  const back = useCallback((): void => {
    const [y, x, zoom] = latest.current.home;
    map.current?.easeTo({ center: [x, y], zoom, duration: STEP_MS });
  }, []);

  const button = (label: string, icon: React.ReactNode, press: () => void): React.ReactElement => (
    <ActionIcon variant="default" size={handheld ? 40 : 30} aria-label={label} title={label} onClick={press}>{icon}</ActionIcon>
  );
  return (
    <Box className={styles.mapBlock}>
      <Box
        ref={frame}
        className={styles.map}
        data-state={state}
        data-own-swipe
        onKeyDown={(event) => { if (event.key === 'Home' && state === 'drawn') { event.preventDefault(); event.stopPropagation(); back(); } }}
      >
        <div ref={stage} className={styles.stage} />
        {state === 'reading' && <Box className={styles.mapNote}><Loader size={18} aria-hidden /><Text fz="var(--font-size-sm)" c="var(--text-muted)">{t('widget.place.map.reading')}</Text></Box>}
        {state === 'failed' && (
          <Box className={styles.mapNote}>
            <StatusLine tone="warning">{t('widget.place.map.failed')}</StatusLine>
            <AppButton variant="light" size="compact-sm" className={styles.small} onClick={() => setAttempt(attempt + 1)}>{t('widget.read.again')}</AppButton>
          </Box>
        )}
        {state === 'drawn' && (
          <Box className={styles.mapButtons}>
            {camera && button(t('widget.place.map.back'), <LocateFixed size={16} aria-hidden />, back)}
            {button(t('widget.place.map.closer'), <Plus size={16} aria-hidden />, () => zoomBy(2))}
            {button(t('widget.place.map.farther'), <Minus size={16} aria-hidden />, () => zoomBy(0.5))}
          </Box>
        )}
      </Box>
      <Box className={styles.credit}>
        <span>{handheld ? t('widget.place.map.fingers') : fillTemplate(t('widget.place.map.hint'), { key })}</span>
        <span>
          {'© '}
          {MAP_CREDITS.map(([name, url], i) => (
            <React.Fragment key={name}>
              {i > 0 && ' · '}
              <Anchor href={url} data-inline fz="inherit" c="inherit" underline="hover" onClick={(event) => { event.preventDefault(); void clipboardApi.openExternalUrl(url); }}>{name}</Anchor>
            </React.Fragment>
          ))}
        </span>
      </Box>
    </Box>
  );
}

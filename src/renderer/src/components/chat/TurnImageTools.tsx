import { useState } from 'react';
import { Box, Group, Image, Slider, Stack, Text } from '@mantine/core';
import type { TurnMeta } from '../../../../shared/conversationDoc';
import { readTurnAttachments, readTurnFiles, readTurnMedia } from '../../../../shared/conversationDoc';
import { isImageFile, parseImageCommand } from '../../../../shared/imageTools';
import { turnMediaKind } from '../../../../shared/turnMedia';
import { mediaSrc } from '../../utils/mediaSrc';
import { fileButton } from '../../utils/deviceFiles';
import { useAppStore } from '../../store/appStore';
import { AppButton } from '../AppButton';
import { AppTextInput } from '../AppTextInput';

type Translate = (key: string) => string;

function Comparison({ before, after, t }: { before: string; after: string; t: Translate }) {
  const [split, setSplit] = useState(50);
  const [failed, setFailed] = useState(false);
  if (failed) return <Text size="sm" c="dimmed">{t('chat.imageTools.noPreview')}</Text>;
  return (
    <Stack gap={6} maw={600} pb={8}>
      <Group justify="space-between">
        <Text size="sm">{t('chat.imageTools.original')}</Text>
        <Text size="sm">{t('chat.imageTools.result')}</Text>
      </Group>
      <Box pos="relative" style={{ overflow: 'hidden' }}>
        <Image src={mediaSrc(before)} alt={t('chat.imageTools.original')} fit="contain" mah={420}
          style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} onError={() => setFailed(true)} />
        <Image src={mediaSrc(after)} alt={t('chat.imageTools.result')} fit="contain"
          pos="absolute" top={0} left={0} w="100%" h="100%"
          style={{ clipPath: `inset(0 0 0 ${split}%)` }} onError={() => setFailed(true)} />
        <Box pos="absolute" top={0} bottom={0} left={`${split}%`} w={2} bg="var(--mantine-primary-color-filled)" />
      </Box>
      <Slider value={split} onChange={setSplit} thumbLabel={t('chat.imageTools.compare')}
        thumbValueText={(value) => `${t('chat.imageTools.original')} ${value}%`} />
    </Stack>
  );
}

function ImageResult({ before, after, t }: { before?: string; after: string; t: Translate }) {
  const [open, setOpen] = useState(false);
  const saved = fileButton();
  const SavedIcon = saved.icon;
  const show = before && turnMediaKind(before) === 'image' && turnMediaKind(after) === 'image';
  return (
    <>
      <Group gap={6}>
        <AppButton variant="light" size="compact-sm" maw="100%" leftSection={<SavedIcon size={14} />}
          onClick={() => saved.run(after)}>
          {after.split(/[\\/]/).pop()}
        </AppButton>
        {show && (
          <AppButton variant="subtle" size="compact-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {t('chat.imageTools.compare')}
          </AppButton>
        )}
      </Group>
      {open && show && <Comparison before={before} after={after} t={t} />}
    </>
  );
}

interface ImageToolsProps {
  meta: TurnMeta;
  onReply: (line: string, originals: string[]) => void;
  t: Translate;
}

export function turnImageSources(meta: TurnMeta): string[] {
  const original = readTurnAttachments(meta).flatMap(({ path }) => path && isImageFile(path) ? [path] : []);
  if (meta.c === 'image') return original;
  return [...original, ...readTurnMedia(meta).filter(isImageFile), ...readTurnFiles(meta).filter(isImageFile)];
}

export function TurnImageTools({ meta, onReply, t }: ImageToolsProps) {
  const enabled = useAppStore((s) => s.imageToolsEnabled);
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState('/image ');
  const [index, setIndex] = useState<number | null>(null);
  const local = meta.c === 'image';
  const files = local ? readTurnFiles(meta) : [];
  const sources = turnImageSources(meta);
  const choices = enabled && sources.length > 0;
  const missing = enabled && local && !sources.length && (files.length > 0 || (Array.isArray(meta.a) && meta.a.length > 0));
  if (!files.length && !choices && !missing) return null;
  const selected = open && index !== null && sources[index] ? [sources[index]] : sources;
  const send = (text: string): void => onReply(text, selected);
  return (
    <Stack gap={8} mt={10} data-find-omit>
      {files.map((file, i) => {
        const source = Array.isArray(meta.im) ? meta.im[i] : undefined;
        const before = Number.isInteger(source) && source !== undefined ? readTurnAttachments(meta)[source]?.path : undefined;
        const retry = Array.isArray(meta.ir) ? meta.ir[i] : null;
        return (
          <Stack key={file} gap={4}>
            <ImageResult before={before} after={file} t={t} />
            {enabled && before && isImageFile(before) && typeof retry === 'string' && parseImageCommand(retry)?.kind === 'convert' && (
              <Group><AppButton variant="light" size="compact-sm" onClick={() => onReply(retry, [before])}>
                {t('bot.chat.image.smaller')}
              </AppButton></Group>
            )}
          </Stack>
        );
      })}
      {missing && <Text size="sm" c="dimmed">{t('imageTools.missing')}</Text>}
      {choices && (
        <Group gap={6}>
          {local && <>
            <AppButton variant="light" size="compact-sm" onClick={() => send('/image compress')}>
              {t('imageTools.optimized')}
            </AppButton>
            <AppButton variant="light" size="compact-sm" onClick={() => send('/image compress max')}>
              {t('imageTools.max')}
            </AppButton>
          </>}
          <AppButton variant="subtle" size="compact-sm" ml={local ? undefined : -8} aria-expanded={open} onClick={() => setOpen(!open)}>
            {t('chat.imageTools.reply')}
          </AppButton>
        </Group>
      )}
      {choices && open && (
        <Box component="form" onSubmit={(event) => { event.preventDefault(); send(line.trim()); }}>
          {sources.length > 1 && (
            <Group mb={8} gap={4}>
              <AppButton type="button" variant={index === null ? 'light' : 'subtle'} size="compact-sm" aria-pressed={index === null}
                onClick={() => setIndex(null)}>{t('chat.imageTools.all')}</AppButton>
              {sources.map((path, i) => (
                <AppButton key={`${i}-${path}`} type="button" maw="100%" variant={i === index ? 'light' : 'subtle'} size="compact-sm"
                  aria-pressed={i === index} onClick={() => setIndex(i)}>{path.split(/[\\/]/).pop()}</AppButton>
              ))}
            </Group>
          )}
          <Group gap={6} wrap="nowrap">
            <AppTextInput flex={1} mono aria-label={t('chat.imageTools.reply')} value={line}
              onChange={(event) => setLine(event.currentTarget.value)} />
            <AppButton type="submit" size="sm" disabled={!line.trim()}>{t('input.send')}</AppButton>
          </Group>
        </Box>
      )}
    </Stack>
  );
}

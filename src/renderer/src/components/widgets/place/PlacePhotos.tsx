import React, { useState } from 'react';
import { Box, UnstyledButton } from '@mantine/core';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { mediaSrc } from '../../../utils/mediaSrc';
import { MediaViewer } from '../../chat/mediaViewer/MediaViewer';
import { useTurnFileMenu } from '../../chat/TurnFileMenu';
import styles from './place.module.css';

const WIDE = 5;
const NARROW = 3;

export function PlacePhotos({ files, name, t }: { files: readonly string[]; name: string; t: (key: string) => string }): React.ReactElement | null {
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const [viewing, setViewing] = useState<number | null>(null);
  const { openMenu, menu } = useTurnFileMenu();
  const present = files.filter((file) => !missing.has(file));
  const total = present.length;
  if (total === 0) return null;
  return (
    <>
      <Box className={styles.photos} data-tiles={Math.min(total, WIDE)}>
        {present.slice(0, WIDE).map((file, i) => (
          <UnstyledButton
            key={file}
            className={styles.photo}
            aria-label={fillTemplate(t('widget.place.photo'), { name, number: i + 1, total })}
            onClick={() => setViewing(i)}
            onContextMenu={(event) => openMenu(file, event)}
          >
            <img src={mediaSrc(file)} alt="" draggable={false} onError={() => setMissing((held) => new Set(held).add(file))} />
            {i === NARROW - 1 && total > NARROW && <span className={styles.more} data-on="narrow">{`+${total - NARROW}`}</span>}
            {i === WIDE - 1 && total > WIDE && <span className={styles.more} data-on="wide">{`+${total - WIDE}`}</span>}
          </UnstyledButton>
        ))}
      </Box>
      <MediaViewer files={present} index={viewing} onIndexChange={setViewing} onClose={() => setViewing(null)} />
      {menu}
    </>
  );
}

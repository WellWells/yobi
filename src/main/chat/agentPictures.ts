import * as path from 'node:path';
import type { AgentRunState } from '../../shared/types';
import { chatMediaDir } from '../chatMedia';
import type { DrawImage } from '../flow/agent/agentDrawImage';
import { saveRunState } from '../flow/agent/agentRunStore';
import { agentReadPathFor } from '../flow/agent/agentSandbox';
import type { SearchImages } from '../flow/agent/agentImageSearch';
import { searchImages } from '../search/imageSearch';
import { sendLog } from '../helpers';
import { keepFoundPictures } from './foundPictures';
import { drawPicturesForAgent } from './imageCommand';
import { askerLocale } from '../askerLanguage';

export function agentImageFinder(state: AgentRunState): SearchImages {
  const shown = new Set<string>();
  return async (query, count, signal) => {
    const hits = await searchImages(query, askerLocale(), signal);
    const found = await keepFoundPictures(hits, count, { skip: shown, ...(signal ? { signal } : {}) });
    sendLog(`🖼️ [Image search] "${query}" — ${hits.length} result(s), ${found.length} photo(s) kept`);
    for (const picture of found) shown.add(picture.hit.image);
    if (found.length > 0) {
      state.pictures = [...(state.pictures ?? []), ...found.map((picture) => picture.file)];
      state.updatedAt = new Date().toISOString();
      await saveRunState(state);
    }
    const pictures = await Promise.all(found.map(async (picture) => {
      const readPath = await agentReadPathFor(picture.file);
      return { title: picture.hit.title, page: picture.hit.page, ...(readPath ? { path: readPath } : {}) };
    }));
    return { pictures, results: hits.length };
  };
}

export function agentPictureDrawer(state: AgentRunState): DrawImage {
  return async (prompt, provider) => {
    const drawing = await drawPicturesForAgent(prompt, provider);
    if (drawing.files.length > 0) {
      state.pictures = [...(state.pictures ?? []), ...drawing.files];
      state.updatedAt = new Date().toISOString();
      await saveRunState(state);
    }
    const paths = await Promise.all(drawing.files.map(agentReadPathFor));
    return {
      count: drawing.files.length,
      provider: drawing.providerLabel,
      reply: drawing.reply,
      paths: paths.filter((name): name is string => name !== null),
      ...(drawing.miss === 'limit' ? { limit: true } : {}),
      ...(drawing.instead ? { instead: drawing.instead } : {}),
    };
  };
}

export function agentPictureKeeper(state: AgentRunState): (files: readonly string[]) => Promise<void> {
  return async (files) => {
    const fresh = files.filter((file) => !(state.pictures ?? []).includes(file));
    if (fresh.length === 0) return;
    state.pictures = [...(state.pictures ?? []), ...fresh];
    state.updatedAt = new Date().toISOString();
    await saveRunState(state);
  };
}

export function inChatMedia(files: unknown, dir?: string): string[] {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) return [];
  const root = path.resolve(dir ?? chatMediaDir());
  return list.filter((file): file is string => typeof file === 'string' && file !== '' && path.dirname(path.resolve(file)) === root);
}

export function runPictures(state: AgentRunState, dir?: string): string[] {
  return inChatMedia(state.pictures, dir);
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTACHMENT_STASH_MAX_BYTES,
  BYOK_IMAGE_MAX_FILES,
  PROVIDER_ATTACHMENT_POLICIES,
  PROVIDER_LABELS,
  isByokTargetUrl,
  providerFromUrl,
  type PromptAttachment,
  type StashedAttachment,
} from '../../../shared/types';
import {
  BYOK_IMAGE_ACCEPT,
  attachmentAcceptFor,
  attachmentRefusalFor,
  isByokImageFile,
  megabytesLabel,
  type AttachmentRefusal,
} from '../../../shared/attachmentFormats';
import { isImageFile } from '../../../shared/imageTools';
import { fillTemplate } from '../../../shared/fillTemplate';
import { attachmentApi, systemApi } from '../api/electronApi';
import { baseNameOf } from '../../../shared/conversationMove';
import { turnMediaKind } from '../../../shared/turnMedia';
import { imageThumbnailDataUrl } from '../utils/imageThumbnail';
import { keepFiles, keptFiles } from '../utils/keptDraft';
import { mediaSrc } from '../utils/mediaSrc';
import type { ModelOption } from '../config/models';
import { useAppStore } from '../store/appStore';

let attachmentSeq = 0;

function nextAttachmentId(): string {
  attachmentSeq += 1;
  return `att-${attachmentSeq}`;
}

type IntakeFailure = 'noPath' | 'tooLarge';

function isFailure(value: PromptAttachment | IntakeFailure): value is IntakeFailure {
  return typeof value === 'string';
}

async function resolveAttachment(file: File, thumbnail: Promise<string | null>): Promise<PromptAttachment | IntakeFailure> {
  const previewUrl = (await thumbnail) ?? undefined;

  let path = '';
  try {
    path = systemApi.getPathForFile(file);
  } catch {
    path = '';
  }
  if (path) {
    return { id: nextAttachmentId(), name: file.name, size: file.size, mimeType: file.type, path, previewUrl };
  }

  if (file.size > ATTACHMENT_STASH_MAX_BYTES) return 'tooLarge';
  try {
    const stashed = await attachmentApi.stashBytes({
      name: file.name,
      mimeType: file.type,
      data: new Uint8Array(await file.arrayBuffer()),
    });
    return { ...fromStashed(stashed), previewUrl: previewUrl ?? stashed.preview };
  } catch {
    return 'noPath';
  }
}

function fromStashed(stashed: StashedAttachment): PromptAttachment {
  return {
    id: nextAttachmentId(),
    name: stashed.name,
    size: stashed.size,
    mimeType: stashed.mimeType,
    path: stashed.path,
    previewUrl: stashed.preview,
  };
}

function attachmentRulesOf(modelUrl: string, byokModels: readonly ModelOption[]) {
  const provider = providerFromUrl(modelUrl);
  const isByokTarget = isByokTargetUrl(modelUrl);
  const byokOption = isByokTarget ? byokModels.find((m) => m.url === modelUrl) : undefined;
  const imagesOnly = byokOption?.imageInput === true;
  const modelLimit = isByokTarget
    ? (imagesOnly ? BYOK_IMAGE_MAX_FILES : 0)
    : PROVIDER_ATTACHMENT_POLICIES[provider].maxFiles;
  return { provider, isByokTarget, byokOption, imagesOnly, modelLimit, label: isByokTarget ? byokOption?.label ?? 'BYOK' : PROVIDER_LABELS[provider] };
}

function refusalText(refusal: AttachmentRefusal, provider: string, t: (key: string) => string): string {
  return refusal.kind === 'tooLarge'
    ? fillTemplate(t('attach.tooLargeFor'), { provider, size: megabytesLabel(refusal.maxBytes) })
    : fillTemplate(t('attach.formatRefused'), { provider, ext: refusal.extension });
}

export function uploadRefusal(
  modelUrl: string,
  files: readonly { name: string; size?: number; mimeType?: string }[],
  t: (key: string) => string,
): string | null {
  if (files.length === 0) return null;
  const { byokModels, byokGroupModels } = useAppStore.getState();
  const { provider, isByokTarget, imagesOnly, modelLimit, label } = attachmentRulesOf(modelUrl, [...byokModels, ...byokGroupModels]);
  if (!modelLimit) return fillTemplate(t('attach.unsupported'), { provider: label });
  for (const file of files) {
    if (imagesOnly && !isByokImageFile(file.mimeType, file.name)) return fillTemplate(t('attach.imagesOnly'), { provider: label });
    const refused = isByokTarget ? null : attachmentRefusalFor(provider, file.name, file.size ?? 0);
    if (refused) return refusalText(refused, label, t);
  }
  return files.length > modelLimit ? fillTemplate(t('attach.limit.reached'), { max: modelLimit }) : null;
}

const previewOf = (path: string): Pick<PromptAttachment, 'previewUrl'> => (turnMediaKind(path) === 'image' ? { previewUrl: mediaSrc(path) } : {});

export interface ArrivingAttachment {
  id: string;
  name: string;
  size: number;
  previewUrl?: string;
}

function pickedBefore(): PromptAttachment[] {
  return keptFiles().map((file) => ({ ...file, id: nextAttachmentId(), ...previewOf(file.path) }));
}

export interface UsePromptAttachmentsResult {
  attachments: PromptAttachment[];
  arriving: ArrivingAttachment[];
  maxFiles: number;
  unsupportedReason: string | null;
  restriction: string | null;
  accept: string;
  notice: string | null;
  addFiles: (files: File[]) => void;
  addFromClipboard: () => void;
  addStashed: (stashed: StashedAttachment) => void;
  room: number;
  restoreFiles: (paths: readonly string[]) => string[];
  removeAttachment: (id: string) => void;
  clearAttachments: () => void;
  dismissNotice: () => void;
  canUpload: () => boolean;
}

export function usePromptAttachments(
  modelUrl: string,
  t: (key: string) => string,
  localImages = false,
): UsePromptAttachmentsResult {
  const [attachments, setAttachments] = useState<PromptAttachment[]>(pickedBefore);
  const [arriving, setArriving] = useState<ArrivingAttachment[]>([]);
  const arrivingRef = useRef<ArrivingAttachment[]>([]);
  const changeArriving = useCallback((next: ArrivingAttachment[]): void => {
    arrivingRef.current = next;
    setArriving(next);
  }, []);
  const [notice, setNotice] = useState<string | null>(null);

  const byokModels = useAppStore((s) => s.byokModels);
  const byokGroupModels = useAppStore((s) => s.byokGroupModels);
  const { provider, isByokTarget, byokOption, imagesOnly, modelLimit, label: providerLabel } = attachmentRulesOf(modelUrl, [...byokModels, ...byokGroupModels]);
  const maxFiles = localImages && modelLimit === 0 ? BYOK_IMAGE_MAX_FILES : modelLimit;
  const acceptsType = useCallback((name: string, mime: string) => {
    if (localImages && isImageFile(name)) return true;
    return modelLimit > 0 && (!imagesOnly || isByokImageFile(mime, name));
  }, [localImages, modelLimit, imagesOnly]);

  const attachmentsRef = useRef<PromptAttachment[]>([]);
  attachmentsRef.current = attachments;
  useEffect(() => keepFiles(attachments), [attachments]);

  const limitNotice = useCallback(
    () => fillTemplate(t('attach.limit.reached'), { max: maxFiles }),
    [maxFiles, t],
  );

  const unsupportedReason = useMemo(
    () => (maxFiles > 0 ? null : fillTemplate(t('attach.unsupported'), { provider: providerLabel })),
    [maxFiles, providerLabel, t],
  );

  const restriction = useMemo(
    () => localImages && !modelLimit ? t('chat.imageTools.localOnly')
      : imagesOnly ? fillTemplate(t('attach.imagesOnly'), { provider: providerLabel }) : null,
    [imagesOnly, localImages, modelLimit, providerLabel, t],
  );

  const pageRefusal = useCallback(
    (name: string, size = 0): AttachmentRefusal | null => (isByokTarget ? null : attachmentRefusalFor(provider, name, size)),
    [isByokTarget, provider],
  );

  const refusalNotice = useCallback((refusal: AttachmentRefusal): string => refusalText(refusal, providerLabel, t), [providerLabel, t]);

  const canUpload = useCallback((): boolean => {
    const refused = uploadRefusal(modelUrl, attachmentsRef.current, t);
    if (refused) setNotice(refused);
    return !refused;
  }, [modelUrl, t]);

  const commit = useCallback((accepted: PromptAttachment[]): number => {
    const current = attachmentsRef.current;
    const room = Math.max(0, maxFiles - current.length);
    const kept = accepted.slice(0, room);
    if (kept.length === 0) return 0;
    const next = [...current, ...kept];
    attachmentsRef.current = next;
    setAttachments(next);
    return kept.length;
  }, [maxFiles]);

  const addFiles = useCallback((dropped: File[]) => {
    if (dropped.length === 0) return;
    if (unsupportedReason) {
      setNotice(unsupportedReason);
      return;
    }
    const typed = dropped.filter((file) => acceptsType(file.name, file.type));
    const refused = dropped.length - typed.length;
    const pageRefusals: AttachmentRefusal[] = [];
    const incoming = typed.filter((file) => {
      if (localImages && isImageFile(file.name)) return true;
      const refusal = pageRefusal(file.name, file.size);
      if (refusal) pageRefusals.push(refusal);
      return !refusal;
    });
    const pageNotices = [...new Set(pageRefusals.map(refusalNotice))];
    if (incoming.length === 0) {
      setNotice(pageNotices.length > 0 ? pageNotices.join(' ') : restriction);
      return;
    }
    const room = Math.max(0, maxFiles - attachmentsRef.current.length - arrivingRef.current.length);
    if (room <= 0) {
      setNotice(limitNotice());
      return;
    }
    const taken = incoming.slice(0, room);
    const coming = taken.map((file): ArrivingAttachment => ({ id: nextAttachmentId(), name: file.name, size: file.size }));
    changeArriving([...arrivingRef.current, ...coming]);
    const thumbnails = taken.map(imageThumbnailDataUrl);
    thumbnails.forEach((thumbnail, index) => void thumbnail.then((previewUrl) => {
      if (previewUrl) changeArriving(arrivingRef.current.map((item) => (item.id === coming[index].id ? { ...item, previewUrl } : item)));
    }));
    void (async () => {
      const results = await Promise.all(taken.map((file, index) => resolveAttachment(file, thumbnails[index])));
      const resolved = results.filter((_, index) => arrivingRef.current.some(({ id }) => id === coming[index].id));
      changeArriving(arrivingRef.current.filter((item) => !coming.some(({ id }) => id === item.id)));
      if (resolved.length === 0) return;
      const accepted = resolved.filter((entry): entry is PromptAttachment => !isFailure(entry));
      const stored = commit(accepted);

      const notices: string[] = [];
      if (refused > 0 && restriction) notices.push(restriction);
      notices.push(...pageNotices);
      if (resolved.includes('tooLarge')) notices.push(t('attach.tooLarge'));
      if (resolved.includes('noPath')) notices.push(t('attach.noPath'));
      if (incoming.length > room || stored < accepted.length) notices.push(limitNotice());
      setNotice(notices.length > 0 ? notices.join(' ') : null);
    })();
  }, [changeArriving, commit, acceptsType, localImages, limitNotice, maxFiles, pageRefusal, refusalNotice, restriction, t, unsupportedReason]);

  const refusal = useCallback((): string | null => {
    if (unsupportedReason) return unsupportedReason;
    if (attachmentsRef.current.length >= maxFiles) return limitNotice();
    return null;
  }, [limitNotice, maxFiles, unsupportedReason]);

  const takeStashed = useCallback((stashed: StashedAttachment) => {
    const refused = refusal();
    if (refused) {
      setNotice(refused);
      return;
    }
    if (!acceptsType(stashed.name, stashed.mimeType)) {
      setNotice(restriction);
      return;
    }
    const pageRefused = pageRefusal(stashed.name, stashed.size);
    if (pageRefused && !(localImages && isImageFile(stashed.name))) {
      setNotice(refusalNotice(pageRefused));
      return;
    }
    setNotice(commit([fromStashed(stashed)]) > 0 ? null : limitNotice());
  }, [commit, acceptsType, localImages, limitNotice, pageRefusal, refusal, refusalNotice, restriction]);

  const addFromClipboard = useCallback(() => {
    const refused = refusal();
    if (refused) {
      setNotice(refused);
      return;
    }
    void (async () => {
      let stashed: StashedAttachment | null = null;
      try {
        stashed = await attachmentApi.fromClipboard();
      } catch {
        stashed = null;
      }
      if (!stashed) {
        setNotice(t('attach.clipboard.empty'));
        return;
      }
      takeStashed(stashed);
    })();
  }, [refusal, t, takeStashed]);

  const restoreFiles = useCallback((paths: readonly string[]): string[] => {
    const files = paths.filter(Boolean);
    const fitting = Math.max(0, maxFiles - attachmentsRef.current.length - arrivingRef.current.length);
    commit(files.slice(0, fitting).map((path) => ({ id: nextAttachmentId(), name: baseNameOf(path), mimeType: '', path, ...previewOf(path) })));
    if (files.length > fitting) setNotice(unsupportedReason ?? limitNotice());
    return files.slice(fitting);
  }, [commit, limitNotice, maxFiles, unsupportedReason]);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
    changeArriving(arrivingRef.current.filter((item) => item.id !== id));
    setNotice(null);
  }, [changeArriving]);

  const clearAttachments = useCallback(() => {
    setAttachments([]);
    changeArriving([]);
    setNotice(null);
  }, [changeArriving]);

  const dismissNotice = useCallback(() => setNotice(null), []);

  useEffect(() => {
    const current = attachmentsRef.current;
    if (current.length === 0) return;
    if (isByokTarget && !byokOption) return;
    if (unsupportedReason) {
      attachmentsRef.current = [];
      setAttachments([]);
      setNotice(unsupportedReason);
      return;
    }
    const allowed = current.filter((item) => acceptsType(item.name, item.mimeType));
    const kept = allowed.slice(0, maxFiles);
    if (kept.length === current.length) return;
    attachmentsRef.current = kept;
    setAttachments(kept);
    setNotice(allowed.length < current.length ? restriction : limitNotice());
  }, [acceptsType, byokOption, isByokTarget, limitNotice, maxFiles, restriction, unsupportedReason]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return {
    attachments,
    arriving,
    maxFiles,
    unsupportedReason,
    restriction,
    accept: localImages && (imagesOnly || !modelLimit) ? 'image/*' : imagesOnly ? BYOK_IMAGE_ACCEPT : attachmentAcceptFor(provider),
    canUpload,
    notice,
    addFiles,
    addFromClipboard,
    addStashed: takeStashed,
    room: Math.max(0, maxFiles - attachments.length - arriving.length),
    restoreFiles,
    removeAttachment,
    clearAttachments,
    dismissNotice,
  };
}

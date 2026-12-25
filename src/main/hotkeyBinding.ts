import { ownsAccelerator, registerHotkey } from './hotkey';
import { config, regionHotkeyFilledIn } from './config';
import { settleFilledInRegionHotkey } from './regionHotkeyDefault';
import { getProviderLabel } from './providers';
import { sendLog, sendWebNotification, createTaskId } from './helpers';
import {
  captureSelectedText,
  checkMacosAccessibility,
  clipboardFingerprint,
  isClipboardCaptureInFlight,
  promptMacosAccessibility,
} from './clipboard';
import { getLangCache, localizeUserFacingError, t } from './i18n';
import { pinsProvider, resolveUrlPrompt } from './urlParser';
import { providerAttachmentCapacity } from './botChat/attachmentPlan';
import { runQuickExport } from './quickExport';
import { runRegionCapture } from './regionCapture';
import { asAskedNow } from './tempChatScope';
import type { QueueManager } from './queueManager';
import type { FlowDefinition } from '../shared/types';
import { compactPreview } from '../shared/textBudget';
import { comboLabel } from '../shared/shortcuts';

export interface HotkeyDeps {
  queue: QueueManager;
}

let _accessibilityPrompted = false;

export function bindHotkey(deps: HotkeyDeps): boolean {
  const { queue } = deps;
  const accelerator = config.hotkey.trim();
  const ok = registerHotkey('main', accelerator, () => asAskedNow(async () => {
    if (process.platform === 'darwin' && !checkMacosAccessibility()) {
      const langData = getLangCache();
      const title = t(langData, 'hotkey.notify.accessibility.title');
      const errorMsg = t(langData, 'hotkey.error.accessibility');
      sendLog(`❌ ${title} — ${errorMsg}`);
      sendWebNotification(title, errorMsg, 'warning');
      if (!_accessibilityPrompted) {
        _accessibilityPrompted = true;
        promptMacosAccessibility();
      }
      return;
    }

    if (isClipboardCaptureInFlight()) {
      sendLog('⏳ Still capturing the previous selection — ignoring this press');
      return;
    }

    const rawText = await captureSelectedText();
    if (!rawText) {
      sendLog('⚠️  Clipboard is empty — nothing to send');
      return;
    }
    const clipboardAtPress = await clipboardFingerprint();

    const langData = getLangCache();
    sendWebNotification(
      t(langData, 'notify.queued.title', { provider: getProviderLabel(config.targetUrl) }),
      t(langData, 'notify.queued.body', { prompt: compactPreview(rawText, 36) }),
      'info',
    );
    let resolved: Awaited<ReturnType<typeof resolveUrlPrompt>>;
    try {
      resolved = await resolveUrlPrompt(rawText, {
        langData,
        youtubePrompt: config.youtubePrompt,
        targetUrl: config.targetUrl,
        onLog: sendLog,
        hotelReviews: true,
        ...(providerAttachmentCapacity(config.targetUrl) > 0 ? { pictures: true } : {}),
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      sendLog(`⚠️ Hotkey prompt not queued: ${raw}`);
      sendWebNotification(t(langData, 'notify.chat.failure.title'), localizeUserFacingError(raw, langData), 'error');
      return;
    }
    const prompt = resolved.prompt;
    const targetUrl = resolved.forceProviderUrl ?? config.targetUrl;

    const id = createTaskId();
    queue.enqueue({
      id,
      prompt,
      displayPrompt: resolved.displayPrompt,
      targetUrl,
      title: resolved.title,
      source: 'hotkey',
      clipboardFingerprint: clipboardAtPress,
      ...(resolved.picture ? { attachments: [resolved.picture], ephemeralAttachments: true } : {}),
      ...(resolved.map ? { mapPlace: resolved.map } : {}),
      ...(pinsProvider(resolved) ? { providerPinned: true as const } : {}),
    });
    sendLog(`[${id}] 🔥 Queued for ${getProviderLabel(targetUrl)} (queue size: ${queue.size + 1})`);
  }));

  if (!accelerator) {
    sendLog('⌨️  Ask hotkey disabled');
    return true;
  }
  if (ok) {
    sendLog(`⌨️  Hotkey registered: ${accelerator}`);
    return true;
  }
  reportBindFailure('hotkey', accelerator);
  return false;
}

function reportBindFailure(what: string, accelerator: string): void {
  if (ownsAccelerator(accelerator)) {
    sendLog(`❌ Failed to register ${what} ${accelerator} — Yobi already uses it (another hotkey or a flow)`);
    return;
  }
  sendLog(`❌ Failed to register ${what} ${accelerator} — another app may already use it`);
  const langData = getLangCache();
  sendWebNotification(
    t(langData, 'hotkey.notify.title'),
    t(langData, 'hotkey.notify.failed', { hotkey: comboLabel(accelerator, process.platform === 'darwin') }),
    'warning',
  );
}

export function bindRegionHotkey(): boolean {
  const accelerator = config.regionHotkey.trim();
  const ok = registerHotkey('region', accelerator, () => {
    void runRegionCapture();
  });

  if (!accelerator) {
    sendLog('⌨️  Screen region hotkey disabled');
    return true;
  }
  if (ok) {
    sendLog(`⌨️  Screen region hotkey registered: ${accelerator}`);
    return true;
  }
  reportBindFailure('screen region hotkey', accelerator);
  return false;
}

export async function bindRegionHotkeyAtLaunch(loadFlows: () => Promise<FlowDefinition[]>): Promise<boolean> {
  if (regionHotkeyFilledIn()) await settleFilledInRegionHotkey(loadFlows);
  return bindRegionHotkey();
}

export function bindQuickExportHotkey(): boolean {
  const accelerator = config.quickExport.hotkey.trim();
  const ok = registerHotkey('quickExport', accelerator, () => {
    void runQuickExport();
  });

  if (!accelerator) {
    sendLog('⌨️  Quick export hotkey disabled');
    return true;
  }
  if (ok) {
    sendLog(`⌨️  Quick export hotkey registered: ${accelerator}`);
    return true;
  }
  reportBindFailure('quick export hotkey', accelerator);
  return false;
}

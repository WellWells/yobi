import type { SkillType } from '../../../shared/types';
import type { FlowExecutorDeps } from '../types';
import { execBreak, execContinue, execIf, execStop, resolveStepTimeoutMs } from '../runtime';
import { DEFAULT_SKILL_CONFIG } from '../../../shared/flowSkillSpecs';
import { judgeProvider, type SkipJudge } from './feedSkip';
import { config as appConfig } from '../../config';
import { execRss, execScraper, execYoutube, execYoutubeSubs } from './feeds';
import { execJs, execRandom, execRun, execText } from './compute';
import { execHttp, execPower, execRestartApp, execSysInfo } from './system';
import { execForex, execStock, execWeather } from './dataSources';
import { execAirQuality } from './airQuality';
import { execCalendar } from './calendar';
import { execMailFetch } from './mailFetch';
import { execAlmanac } from './almanac';
import { execTwInvoice } from './twInvoice';
import { execAppStore } from './appStore';
import { execPriceSearch } from './priceSearch';
import { execFileDelete, execFileDownload, execFileList, execFileRead, execFileWrite } from './fileOps';
import { execShare } from './share';
import { execEmailSend } from './email';
import { execLineSend } from './lineSendStep';
import { execOnChange } from './stateGate';
import { execSearch } from './search';
import { execResearch } from './research';
import { withStopSignal } from '../stopSignal';
import { execGmapReviews } from './mapReviews';
import { execLineRead } from './lineMessages';
import { execTelegramRead } from './telegramRead';
import { execMcp } from './mcpCall';
import { execTranslate } from './translate';
import { execXPosts, execXThread, execXTrends } from './x';
import { execXMedia } from './xMedia';
import { execPttBoard } from './pttBoard';
import { execYoutubeDownload, execYoutubeInfo } from './ytdl';
import { execStickerStore } from './stickerStore';
import {
  execBot,
  execBrowser,
  execBrowserClose,
  execBrowserJs,
  execBrowserOpen,
  execCapture,
  execClipboard,
  execComment,
  execDelay,
  execLlm,
  execLoop,
  execNotify,
  execShell,
} from './actions';

export { execTrustedCalls } from './actions';

function rssSkipJudge(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  signal: AbortSignal | undefined,
): SkipJudge {
  const judgeTimeoutMs = resolveStepTimeoutMs('llm', deps);
  const quiet: FlowExecutorDeps = { ...deps, onStepOutput: undefined, onStepProgress: undefined };
  const provider = judgeProvider(config.skipProvider, appConfig);
  return {
    ask: (prompt) => execLlm({ ...DEFAULT_SKILL_CONFIG.llm, prompt, provider }, quiet, judgeTimeoutMs, signal),
    locale: appConfig.locale,
  };
}

export async function executeSkill(
  type: SkillType,
  stepId: string,
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  switch (type) {
    case 'shell':
      return execShell(config, timeoutMs, signal);
    case 'run':
      return execRun(config);
    case 'js':
      return execJs(config, timeoutMs);
    case 'text':
      return execText(config);
    case 'translate':
      return execTranslate(config, signal);
    case 'random':
      return execRandom(config);
    case 'browser':
      return withStopSignal(signal, () => execBrowser(config, deps.onStepOutput));
    case 'browser_open':
      return execBrowserOpen(config);
    case 'browser_js':
      return execBrowserJs(config, timeoutMs);
    case 'browser_close':
      return execBrowserClose(config);
    case 'llm':
      return execLlm(config, deps, timeoutMs, signal);
    case 'clipboard':
      return withStopSignal(signal, () => execClipboard(config));
    case 'delay':
      return execDelay(config);
    case 'notify':
      return execNotify(config);
    case 'capture':
      return execCapture(config, deps, signal);
    case 'share':
      return execShare(config, deps, signal);
    case 'bot':
      return execBot(config, deps, signal);
    case 'rss':
      return execRss(config, stepId, rssSkipJudge(config, deps, signal), timeoutMs, signal);
    case 'scraper':
      return execScraper(config, stepId);
    case 'search':
      return withStopSignal(signal, () => execSearch(config, deps));
    case 'research':
      return withStopSignal(signal, () => execResearch(config, deps));
    case 'gmap_reviews':
      return execGmapReviews(config, signal);
    case 'line_read':
      return execLineRead(config, stepId, deps);
    case 'line_send':
      return execLineSend(config, deps, signal);
    case 'telegram_read':
      return execTelegramRead(config, deps);
    case 'mcp':
      return execMcp(config, signal, undefined, deps.onDisplayText);
    case 'youtube':
      return execYoutube(config, signal);
    case 'youtube_subs':
      return execYoutubeSubs(config, stepId, signal);
    case 'youtube_info':
      return execYoutubeInfo(config, signal, deps.onStepProgress);
    case 'youtube_download':
      return execYoutubeDownload(config, signal, deps.onStepProgress);
    case 'sticker_store':
      return execStickerStore(config, deps, signal, deps.onStepProgress);
    case 'x_posts':
      return withStopSignal(signal, () => execXPosts(config, stepId));
    case 'x_thread':
      return execXThread(config, signal);
    case 'x_trends':
      return withStopSignal(signal, () => execXTrends(config));
    case 'x_media':
      return execXMedia(config, signal);
    case 'ptt_board':
      return execPttBoard(config, stepId, signal);
    case 'sysinfo':
      return execSysInfo(config);
    case 'http':
      return execHttp(config, timeoutMs);
    case 'power':
      return execPower(config);
    case 'restart_app':
      return execRestartApp();
    case 'file_write':
      return execFileWrite(config);
    case 'file_read':
      return execFileRead(config, signal);
    case 'file_list':
      return execFileList(config);
    case 'file_delete':
      return execFileDelete(config);
    case 'file_download':
      return execFileDownload(config, timeoutMs);
    case 'stock':
      return execStock(config, timeoutMs, deps.onStockChart);
    case 'forex':
      return execForex(config, timeoutMs, deps.onStockChart, deps.onWidget);
    case 'weather':
      return execWeather(config, timeoutMs, deps.onWeatherChart);
    case 'air_quality':
      return execAirQuality(config, timeoutMs);
    case 'almanac':
      return execAlmanac(config, deps.onWidget);
    case 'tw_invoice':
      return execTwInvoice(config, timeoutMs, deps.onWidget);
    case 'app_store':
      return execAppStore(config, signal);
    case 'price_search':
      return execPriceSearch(config, stepId, signal);
    case 'calendar':
      return execCalendar(config, signal);
    case 'mail_fetch':
      return execMailFetch(config, stepId);
    case 'email_send':
      return execEmailSend(config);
    case 'stop':
      return execStop(config);
    case 'comment':
      return execComment(config);
    case 'loop':
      return execLoop(config);
    case 'end_loop':
      return '';
    case 'if':
      return execIf(config);
    case 'end_if':
      return '';
    case 'on_change':
      return execOnChange(config, stepId);
    case 'break':
      return execBreak();
    case 'continue':
      return execContinue();
    default:
      throw new Error(`Unknown skill type: ${type as string}`);
  }
}

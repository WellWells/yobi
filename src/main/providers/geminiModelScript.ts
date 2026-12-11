import { GEMINI_CATALOG_REV } from '../../shared/geminiModels';
import type { GeminiPickerSnapshot, GeminiPickerTarget } from '../../shared/geminiModels';

export const GEMINI_MODE_BUTTON_SELECTOR = '[data-test-id="bard-mode-menu-button"]';
export const GEMINI_MODE_MENU_SELECTOR = '[data-test-id="gem-mode-menu"]';
export const GEMINI_SIGN_IN_ROW_SELECTOR = '[data-test-id="mode-picker-sign-in-button"]';

export type GeminiPickerResult =
  | { ok: true; changed: boolean; snapshot: GeminiPickerSnapshot }
  | { ok: false; reason: 'no-picker' | 'menu-did-not-open' };

const UPSELL_MODE_PREFIX = 'upsell_';

export function isGeminiUpsellModeId(id: string): boolean {
  return id.startsWith(UPSELL_MODE_PREFIX);
}

const VERSION_LED = /^\d+(?:\.\d+)*\s/;

export function withModelNameFirst<T extends { label: string; sublabel: string }>(row: T): T {
  if (VERSION_LED.test(row.label) || !VERSION_LED.test(row.sublabel)) return row;
  return { ...row, label: row.sublabel, sublabel: row.label };
}

interface GeminiRowLines {
  id: string;
  label: string;
  sublabel: string;
}

function withKnownModelName<T extends GeminiRowLines>(row: T, known: readonly GeminiRowLines[]): T {
  if (hasModelName(row)) return row;
  const earlier = known.find((m) => m.id === row.id);
  if (!earlier || !VERSION_LED.test(earlier.label) || earlier.sublabel !== row.label) return row;
  return { ...row, label: earlier.label, sublabel: earlier.sublabel };
}

function hasModelName(row: GeminiRowLines): boolean {
  return VERSION_LED.test(row.label) || VERSION_LED.test(row.sublabel);
}

interface StoredGeminiNames {
  models: readonly GeminiRowLines[];
  rev?: number;
}

export function trustedGeminiCatalog<T extends StoredGeminiNames>(catalog: T | null): T | null {
  if (!catalog || catalog.rev !== GEMINI_CATALOG_REV) return null;
  const secondLines = catalog.models.filter((m) => !hasModelName(m)).map((m) => m.sublabel);
  return new Set(secondLines).size === secondLines.length ? catalog : null;
}

export function namedGeminiPickerResult(
  result: GeminiPickerResult,
  stored: StoredGeminiNames | null = null,
): GeminiPickerResult {
  if (!result.ok) return result;
  const known = stored?.rev === GEMINI_CATALOG_REV ? stored.models : [];
  const models = result.snapshot.models.map((row) => withKnownModelName(withModelNameFirst(row), known));
  return { ...result, snapshot: { ...result.snapshot, models } };
}

export function buildGeminiModelPickerScript(target: GeminiPickerTarget | null): string {
  return `
(async function geminiModelPicker() {
  var BUTTON_SEL = ${JSON.stringify(GEMINI_MODE_BUTTON_SELECTOR)};
  var MENU_SEL = ${JSON.stringify(GEMINI_MODE_MENU_SELECTOR)};
  var SIGN_IN_SEL = ${JSON.stringify(GEMINI_SIGN_IN_ROW_SELECTOR)};
  var UPSELL_PREFIX = ${JSON.stringify(UPSELL_MODE_PREFIX)};
  var TARGET = ${JSON.stringify(target)};

  function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
  function button() { return document.querySelector(BUTTON_SEL); }
  function menu() { return document.querySelector(MENU_SEL); }
  async function waitUntil(test, ms) {
    var end = Date.now() + ms;
    while (Date.now() < end) {
      if (test()) return true;
      await sleep(50);
    }
    return !!test();
  }
  async function openMenu() {
    if (menu()) return true;
    var trigger = button();
    if (!trigger) return false;
    trigger.click();
    return waitUntil(function() { return !!menu(); }, 3000);
  }
  async function closeMenu() {
    if (!menu()) return;
    var trigger = button();
    if (trigger) trigger.click();
    await waitUntil(function() { return !menu(); }, 2000);
  }
  function textOf(row, selector) {
    var node = row.querySelector(selector);
    return node ? (node.textContent || '').replace(/\\s+/g, ' ').trim() : '';
  }
  function rows() {
    var open = menu();
    return open ? Array.prototype.slice.call(open.querySelectorAll('gem-menu-item')) : [];
  }
  function modelRows() {
    return rows().filter(function(row) {
      var id = row.getAttribute('data-mode-id');
      return id !== null && id.indexOf(UPSELL_PREFIX) !== 0;
    });
  }
  function locked(row) { return row.getAttribute('aria-disabled') === 'true'; }
  function thinkingRow() {
    var others = rows().filter(function(row) {
      return !row.hasAttribute('data-mode-id') && !row.matches(SIGN_IN_SEL) && row.getAttribute('aria-haspopup') !== 'true';
    });
    return others.length === 1 ? others[0] : null;
  }
  function read() {
    var switchRow = thinkingRow();
    return {
      models: modelRows().map(function(row) {
        return {
          id: row.getAttribute('data-mode-id'),
          label: textOf(row, '.label'),
          sublabel: textOf(row, '.sublabel'),
          selected: row.classList.contains('selected')
        };
      }),
      thinking: switchRow ? {
        label: textOf(switchRow, '.label'),
        sublabel: textOf(switchRow, '.sublabel'),
        selected: switchRow.classList.contains('selected')
      } : null,
      signedIn: modelRows().length === 0 ? null : !menu().querySelector(SIGN_IN_SEL)
    };
  }
  async function clickAndReopen(row) {
    row.click();
    await waitUntil(function() { return !menu(); }, 2000);
    return openMenu();
  }

  if (!button() && window.__yobiGeminiNoPicker) return { ok: false, reason: 'no-picker' };
  if (!(await waitUntil(function() { return !!button(); }, 2000))) {
    window.__yobiGeminiNoPicker = true;
    return { ok: false, reason: 'no-picker' };
  }
  if (!(await openMenu())) return { ok: false, reason: 'menu-did-not-open' };

  var changed = false;
  if (TARGET && TARGET.modelId) {
    var wanted = modelRows().filter(function(row) { return row.getAttribute('data-mode-id') === TARGET.modelId; })[0];
    if (wanted && !locked(wanted) && !wanted.classList.contains('selected')) {
      changed = true;
      if (!(await clickAndReopen(wanted))) return { ok: false, reason: 'menu-did-not-open' };
    }
  }
  if (TARGET && TARGET.thinking !== null) {
    var switchRow = thinkingRow();
    if (switchRow && switchRow.classList.contains('selected') !== TARGET.thinking) {
      changed = true;
      if (!(await clickAndReopen(switchRow))) return { ok: false, reason: 'menu-did-not-open' };
    }
  }

  var snapshot = read();
  await closeMenu();
  return { ok: true, changed: changed, snapshot: snapshot };
})()`;
}

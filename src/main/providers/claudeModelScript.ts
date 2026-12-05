import type { ClaudePickerSnapshot, ClaudePickerTarget } from '../../shared/claudeModels';

export const CLAUDE_MODEL_TRIGGER_SELECTOR = '[data-testid="model-selector-dropdown"]';
export const CLAUDE_MODEL_MENU_SELECTOR = '[role="menu"][data-cds="ModelSelector"]';
export const CLAUDE_CUSTOM_TOGGLE_SELECTOR = '[data-testid="cw-ms-toggle"]';

export type ClaudePickerResult =
  | { ok: true; changed: boolean; snapshot: ClaudePickerSnapshot }
  | { ok: false; reason: 'no-picker' | 'menu-did-not-open' };

const READ_OFFICIAL_SOURCE = `
  async function readOfficial() {
    var abort = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function() { if (abort) abort.abort(); }, 5000);
    try {
      var res = await fetch('/api/account', { credentials: 'include', signal: abort ? abort.signal : undefined });
      if (!res.ok) return null;
      var data = await res.json();
      var org = (document.cookie.match(/(?:^|; )lastActiveOrg=([^;]+)/) || [])[1] || '';
      var found = [];
      (function walk(value, depth, owner) {
        if (!value || typeof value !== 'object' || depth > 8) return;
        if (Array.isArray(value)) {
          var entries = value.filter(function(item) {
            return item && typeof item.model === 'string' && item.model.indexOf('claude-') === 0 && typeof item.name === 'string';
          });
          if (entries.length > 0 && entries.length === value.length) { found.push({ list: entries, owner: owner }); return; }
          value.forEach(function(item) { walk(item, depth + 1, owner); });
          return;
        }
        var nextOwner = typeof value.uuid === 'string' ? value.uuid : owner;
        Object.keys(value).forEach(function(key) { walk(value[key], depth + 1, nextOwner); });
      })(data, 0, '');
      var mine = found.filter(function(hit) { return org && hit.owner === org; })[0] || found[0];
      if (!mine) return null;
      return mine.list
        .filter(function(item) { return !item.inactive; })
        .map(function(item) { return { id: item.model, name: item.name, legacy: !!item.overflow }; });
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
`;

export function buildClaudeModelPickerScript(target: ClaudePickerTarget | null): string {
  return `
(async function claudeModelPicker() {
  var TRIGGER_SEL = ${JSON.stringify(CLAUDE_MODEL_TRIGGER_SELECTOR)};
  var MENU_SEL = ${JSON.stringify(CLAUDE_MODEL_MENU_SELECTOR)};
  var CUSTOM_SEL = ${JSON.stringify(CLAUDE_CUSTOM_TOGGLE_SELECTOR)};
  var TARGET = ${JSON.stringify(target)};
${READ_OFFICIAL_SOURCE}
  var official = readOfficial();

  function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
  function slice(list) { return Array.prototype.slice.call(list || []); }
  function trigger() { return document.querySelector(TRIGGER_SEL); }
  function root() { return document.querySelector(MENU_SEL); }
  async function waitUntil(test, ms) {
    var end = Date.now() + ms;
    while (Date.now() < end) {
      if (test()) return true;
      await sleep(30);
    }
    return !!test();
  }
  async function openRoot() {
    if (root()) return true;
    var button = trigger();
    if (!button) return false;
    button.click();
    return waitUntil(function() { return !!root(); }, 3000);
  }
  async function closeAll() {
    if (!root()) return;
    var button = trigger();
    if (button) button.click();
    await waitUntil(function() { return !root(); }, 2000);
  }
  function lines(row) {
    return (row.innerText || row.textContent || '').split('\\n')
      .map(function(line) { return line.replace(/\\s+/g, ' ').trim(); })
      .filter(function(line) { return !!line; });
  }
  function describe(row, id) {
    var text = lines(row);
    return { id: id, label: text[0] || id, sublabel: text[1] || '', selected: row.getAttribute('aria-checked') === 'true' };
  }
  function submenuTriggers() {
    var open = root();
    return open ? slice(open.querySelectorAll('[role="menuitem"][aria-haspopup="menu"]')) : [];
  }
  function submenuOf(item) {
    var id = item.getAttribute('aria-controls');
    return id ? document.getElementById(id) : null;
  }
  function hover(item) {
    var box = item.getBoundingClientRect();
    var at = { bubbles: true, clientX: box.left + 10, clientY: box.top + box.height / 2 };
    ['pointerover', 'pointerenter', 'pointermove'].forEach(function(type) {
      item.dispatchEvent(typeof PointerEvent === 'function'
        ? new PointerEvent(type, Object.assign({ pointerType: 'mouse' }, at))
        : new MouseEvent(type, at));
    });
    item.dispatchEvent(new MouseEvent('mouseover', at));
    item.dispatchEvent(new MouseEvent('mousemove', at));
    item.click();
  }
  async function openSubmenu(item) {
    if (item.getAttribute('aria-expanded') !== 'true' || !submenuOf(item)) hover(item);
    var opened = await waitUntil(function() { return item.getAttribute('aria-expanded') === 'true' && !!submenuOf(item); }, 2000);
    return opened ? submenuOf(item) : null;
  }
  function isOptionsMenu(menu) {
    return !!menu.querySelector('[data-effort-id], [role="menuitemcheckbox"]');
  }
  function selectableModels(menu) {
    return slice(menu.querySelectorAll('[data-model-id][role="menuitemradio"]'));
  }
  function lockedIds(menu) {
    return slice(menu.querySelectorAll('[data-model-id]:not([role="menuitemradio"])')).map(function(row) {
      return row.getAttribute('data-model-id');
    });
  }

  var revealedBy = null;
  async function revealModels() {
    var open = root();
    if (!open || open.querySelector('[data-model-id]')) return;
    if (open.querySelector(CUSTOM_SEL + '[aria-pressed="true"]')) return;
    var known = slice(open.querySelectorAll(CUSTOM_SEL + '[aria-pressed="false"]'));
    var pressable = known.length > 0
      ? known
      : slice(open.querySelectorAll('button[aria-pressed="false"]:not([disabled]):not([aria-disabled="true"])'));
    if (pressable.length !== 1) return;
    var button = pressable[0];
    button.click();
    var shown = await waitUntil(function() { return !!(root() && root().querySelector('[data-model-id]')); }, 1500);
    if (shown) { revealedBy = button; return; }
    if (button.isConnected && button.getAttribute('aria-pressed') === 'true') button.click();
  }
  async function hideModelsAgain() {
    var open = root();
    if (!revealedBy || !open) return;
    var button = revealedBy.isConnected ? revealedBy : open.querySelector(CUSTOM_SEL);
    if (button && button.getAttribute('aria-pressed') === 'true') {
      button.click();
      await sleep(150);
    }
  }

  async function eachSubmenu(visit) {
    var triggers = submenuTriggers();
    var allOpened = true;
    for (var i = 0; i < triggers.length; i++) {
      var menu = await openSubmenu(submenuTriggers()[i] || triggers[i]);
      if (!menu) { allOpened = false; continue; }
      if (visit(menu) === true) break;
    }
    return allOpened;
  }
  function describeModels(menu, more) {
    return selectableModels(menu).map(function(row) {
      var entry = describe(row, row.getAttribute('data-model-id'));
      if (more) entry.more = true;
      return entry;
    });
  }
  function modelRow(menu, id) {
    return selectableModels(menu).filter(function(row) { return row.getAttribute('data-model-id') === id; })[0] || null;
  }
  async function pickModel(id) {
    var open = root();
    var direct = open ? modelRow(open, id) : null;
    if (direct) {
      if (direct.getAttribute('aria-checked') === 'true') return false;
      direct.click();
      return true;
    }
    var clicked = false;
    await eachSubmenu(function(menu) {
      if (isOptionsMenu(menu)) return false;
      var row = modelRow(menu, id);
      if (!row) return false;
      if (row.getAttribute('aria-checked') !== 'true') {
        row.click();
        clicked = true;
      }
      return true;
    });
    return clicked;
  }
  async function openOptions() {
    var triggers = submenuTriggers();
    for (var i = 0; i < triggers.length; i++) {
      var menu = await openSubmenu(triggers[i]);
      if (menu && isOptionsMenu(menu)) return menu;
    }
    return null;
  }
  function readOptions(menu) {
    var efforts = slice(menu.querySelectorAll('[data-effort-id]')).map(function(row) {
      return describe(row, row.getAttribute('data-effort-id'));
    });
    var switches = slice(menu.querySelectorAll('[role="menuitemcheckbox"]'));
    var thinking = null;
    if (switches.length === 1) {
      var text = lines(switches[0]);
      thinking = { label: text[0] || '', sublabel: text[1] || '', selected: switches[0].getAttribute('aria-checked') === 'true' };
    }
    return { efforts: efforts, thinking: thinking };
  }
  async function read() {
    var open = root();
    var models = open ? describeModels(open, false) : [];
    var locked = open ? lockedIds(open) : [];
    var options = null;
    var allOpened = await eachSubmenu(function(menu) {
      if (isOptionsMenu(menu)) options = readOptions(menu);
      else {
        models = models.concat(describeModels(menu, true));
        locked = locked.concat(lockedIds(menu));
      }
      return false;
    });
    if (!options && allOpened) options = { efforts: [], thinking: null };
    var pageOrdered = !!open && selectableModels(open).length > 1;
    return { models: models, options: options, pageOrdered: pageOrdered, locked: locked };
  }
  async function reopen() {
    await waitUntil(function() { return !root(); }, 2000);
    if (!(await openRoot())) return false;
    await revealModels();
    return true;
  }

  if (!trigger() && window.__yobiClaudeNoPicker) return { ok: false, reason: 'no-picker' };
  if (!(await waitUntil(function() { return !!trigger(); }, 2000))) {
    window.__yobiClaudeNoPicker = true;
    return { ok: false, reason: 'no-picker' };
  }
  if (!(await openRoot())) return { ok: false, reason: 'menu-did-not-open' };
  await revealModels();

  var changed = false;
  if (TARGET && TARGET.modelId && (await pickModel(TARGET.modelId))) {
    changed = true;
    if (!(await reopen())) return { ok: false, reason: 'menu-did-not-open' };
  }

  if (TARGET && (TARGET.effort || TARGET.thinking !== null)) {
    var menu = await openOptions();
    if (menu && TARGET.effort) {
      var level = slice(menu.querySelectorAll('[data-effort-id]')).filter(function(row) {
        return row.getAttribute('data-effort-id') === TARGET.effort;
      })[0];
      if (level && level.getAttribute('aria-checked') !== 'true') {
        level.click();
        changed = true;
        if (!(await reopen())) return { ok: false, reason: 'menu-did-not-open' };
        menu = await openOptions();
      }
    }
    if (menu && TARGET.thinking !== null) {
      var toggles = slice(menu.querySelectorAll('[role="menuitemcheckbox"]'));
      if (toggles.length === 1 && (toggles[0].getAttribute('aria-checked') === 'true') !== TARGET.thinking) {
        toggles[0].click();
        changed = true;
        await waitUntil(function() { return (toggles[0].getAttribute('aria-checked') === 'true') === TARGET.thinking; }, 1500);
      }
    }
  }

  var snapshot = await read();
  if (!changed) await hideModelsAgain();
  await closeAll();
  snapshot.official = await Promise.race([official, sleep(3000).then(function() { return null; })]);
  return { ok: true, changed: changed, snapshot: snapshot };
})()`;
}

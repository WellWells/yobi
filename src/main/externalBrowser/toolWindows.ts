/*
 * Windows: keeps the browser's reading window out of the taskbar and Alt+Tab. The window already
 * sits off the screen, but an off-screen top-level window still gets a taskbar button. Making it
 * a tool window (WS_EX_TOOLWINDOW, without WS_EX_APPWINDOW) removes the button while the page
 * stays "visible", so the player is not throttled. The style only takes effect on the taskbar
 * after a hide and show, done without activating the window.
 * Only the reading windows are changed: they are the browser's windows that sit far off the screen
 * and are not minimized. The same browser process can also hold a window the person is using (the
 * Netflix watching window), which must keep its taskbar button and Alt+Tab entry.
 * Lazy and best-effort: koffi ships only in Windows builds, and a failure leaves the button for the
 * few seconds of the read.
 */

const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x80;
const WS_EX_APPWINDOW = 0x4_0000;
const SW_HIDE = 0;
const SW_SHOWNOACTIVATE = 4;
/** The class of every Chromium browser's top-level windows. */
const CHROMIUM_WINDOW_CLASS = 'Chrome_WidgetWin_1';
/**
 * A reading window is placed at -32000,-32000 (`readWindowParams`); a monitor left of or above the
 * primary one never reaches this far, and Windows parks minimized windows there too, so those are
 * told apart with IsIconic.
 */
const OFF_SCREEN_EDGE = -20_000;

export interface WindowRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface User32 {
  findWindowEx: (parent: unknown, after: unknown, cls: string, title: string | null) => unknown;
  getWindowThreadProcessId: (hwnd: unknown, pid: number[]) => number;
  isWindowVisible: (hwnd: unknown) => boolean;
  getWindowLong: (hwnd: unknown, index: number) => number;
  setWindowLong: (hwnd: unknown, index: number, value: number) => number;
  showWindow: (hwnd: unknown, cmd: number) => boolean;
  isIconic: (hwnd: unknown) => boolean;
  getWindowRect: (hwnd: unknown, rect: WindowRect) => boolean;
}

let user32: Promise<User32 | null> | null = null;

function loadUser32(): Promise<User32 | null> {
  user32 ??= (async () => {
    try {
      const koffi = (await import('koffi')).default;
      const lib = koffi.load('user32.dll');
      // A named opaque pointer, as a Win32 HANDLE; the name is global to koffi, so it is Yobi's own.
      const name = 'YobiBrowserHWND';
      koffi.pointer(name, koffi.opaque());
      const rect = 'YobiBrowserRECT';
      koffi.struct(rect, { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
      return {
        findWindowEx: lib.func(`${name} __stdcall FindWindowExW(${name}, ${name}, const char16_t *, const char16_t *)`),
        getWindowThreadProcessId: lib.func(`uint32_t __stdcall GetWindowThreadProcessId(${name}, _Out_ uint32_t *)`),
        isWindowVisible: lib.func(`bool __stdcall IsWindowVisible(${name})`),
        getWindowLong: lib.func(`int32_t __stdcall GetWindowLongW(${name}, int)`),
        setWindowLong: lib.func(`int32_t __stdcall SetWindowLongW(${name}, int, int32_t)`),
        showWindow: lib.func(`bool __stdcall ShowWindow(${name}, int)`),
        isIconic: lib.func(`bool __stdcall IsIconic(${name})`),
        getWindowRect: lib.func(`bool __stdcall GetWindowRect(${name}, _Out_ ${rect} *)`),
      } as unknown as User32;
    } catch {
      return null;
    }
  })();
  return user32;
}

/** The extended style of a tool window: no taskbar button, no Alt+Tab entry. */
export function toolWindowStyle(exStyle: number): number {
  return (exStyle | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
}

/** Whether a window is a reading window: far off the screen and not minimized. */
function isReadingWindow(api: User32, hwnd: unknown): boolean {
  if (api.isIconic(hwnd)) return false;
  const rect: WindowRect = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!api.getWindowRect(hwnd, rect)) return false;
  return rect.left <= OFF_SCREEN_EDGE && rect.top <= OFF_SCREEN_EDGE;
}

/**
 * Turns the reading windows of the browser process `pid` into tool windows, leaving its on-screen
 * and minimized windows alone. Returns how many it changed.
 */
export function hideReadingWindows(api: User32, pid: number): number {
  let changed = 0;
  try {
    for (let hwnd = api.findWindowEx(null, null, CHROMIUM_WINDOW_CLASS, null); hwnd; hwnd = api.findWindowEx(null, hwnd, CHROMIUM_WINDOW_CLASS, null)) {
      const owner = [0];
      if (!api.getWindowThreadProcessId(hwnd, owner) || owner[0] !== pid || !api.isWindowVisible(hwnd)) continue;
      if (!isReadingWindow(api, hwnd)) continue;
      const style = api.getWindowLong(hwnd, GWL_EXSTYLE);
      if (toolWindowStyle(style) === style) continue;
      api.showWindow(hwnd, SW_HIDE);
      api.setWindowLong(hwnd, GWL_EXSTYLE, toolWindowStyle(style));
      api.showWindow(hwnd, SW_SHOWNOACTIVATE);
      changed++;
    }
  } catch {
    return changed;
  }
  return changed;
}

/**
 * Turns the reading windows of the browser process `pid` into tool windows. Returns how many it
 * changed (0 off Windows or when koffi is unavailable).
 */
export async function hideBrowserWindowsFromTaskbar(pid: number): Promise<number> {
  if (process.platform !== 'win32' || !pid) return 0;
  const api = await loadUser32();
  if (!api) return 0;
  return hideReadingWindows(api, pid);
}

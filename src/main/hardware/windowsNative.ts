type NativeCall = (...args: unknown[]) => Promise<number>;

export interface HardwareApi {
  addressOf: (buffer: Buffer) => bigint;
  enumAdapters: NativeCall;
  queryAdapterInfo: NativeCall;
  closeAdapter: NativeCall;
  pdhOpenQuery: NativeCall;
  pdhAddEnglishCounter: NativeCall;
  pdhCollect: NativeCall;
  pdhFormattedArray: NativeCall;
  pdhCloseQuery: NativeCall;
  deviceIdListSize: (length: number[], filter: null, flags: number) => number;
  deviceIdList: (filter: null, buffer: Buffer, length: number, flags: number) => number;
  locateDevice: (device: number[], id: string, flags: number) => number;
  deviceProperty: (device: number, key: Buffer, type: number[], buffer: Buffer, size: number[], flags: number) => number;
  systemPowerStatus: (status: Buffer) => number;
}

export function nativeBuffer(bytes: number): Buffer {
  return Buffer.from(new ArrayBuffer(bytes));
}

let loaded: Promise<HardwareApi | null> | null = null;

async function load(): Promise<HardwareApi | null> {
  try {
    const koffi = (await import('koffi')).default;
    const gdi32 = koffi.load('gdi32.dll');
    const pdh = koffi.load('pdh.dll');
    const cfgmgr32 = koffi.load('cfgmgr32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const offThread = (lib: typeof gdi32, declaration: string): NativeCall => {
      const fn = lib.func(declaration);
      return (...args) => new Promise((resolve, reject) => {
        fn.async(...args, (err: unknown, result: number) => (err ? reject(err) : resolve(result)));
      });
    };
    return {
      addressOf: (buffer) => BigInt(koffi.address(buffer)),
      enumAdapters: offThread(gdi32, 'int __stdcall D3DKMTEnumAdapters2(void *)'),
      queryAdapterInfo: offThread(gdi32, 'int __stdcall D3DKMTQueryAdapterInfo(void *)'),
      closeAdapter: offThread(gdi32, 'int __stdcall D3DKMTCloseAdapter(void *)'),
      pdhOpenQuery: offThread(pdh, 'uint32_t __stdcall PdhOpenQueryW(void *, uintptr_t, _Out_ uintptr_t *)'),
      pdhAddEnglishCounter: offThread(pdh, 'uint32_t __stdcall PdhAddEnglishCounterW(uintptr_t, str16, uintptr_t, _Out_ uintptr_t *)'),
      pdhCollect: offThread(pdh, 'uint32_t __stdcall PdhCollectQueryData(uintptr_t)'),
      pdhFormattedArray: offThread(pdh, 'uint32_t __stdcall PdhGetFormattedCounterArrayW(uintptr_t, uint32_t, _Inout_ uint32_t *, _Out_ uint32_t *, void *)'),
      pdhCloseQuery: offThread(pdh, 'uint32_t __stdcall PdhCloseQuery(uintptr_t)'),
      deviceIdListSize: cfgmgr32.func('uint32_t __stdcall CM_Get_Device_ID_List_SizeW(_Out_ uint32_t *, str16, uint32_t)'),
      deviceIdList: cfgmgr32.func('uint32_t __stdcall CM_Get_Device_ID_ListW(str16, void *, uint32_t, uint32_t)'),
      locateDevice: cfgmgr32.func('uint32_t __stdcall CM_Locate_DevNodeW(_Out_ uint32_t *, str16, uint32_t)'),
      deviceProperty: cfgmgr32.func('uint32_t __stdcall CM_Get_DevNode_PropertyW(uint32_t, void *, _Out_ uint32_t *, void *, _Inout_ uint32_t *, uint32_t)'),
      systemPowerStatus: kernel32.func('int __stdcall GetSystemPowerStatus(void *)'),
    } as HardwareApi;
  } catch {
    return null;
  }
}

export function loadHardwareApi(): Promise<HardwareApi | null> {
  loaded ??= load();
  return loaded;
}

export async function requireHardwareApi(): Promise<HardwareApi> {
  const api = await loadHardwareApi();
  if (!api) throw new Error('native hardware calls are unavailable');
  return api;
}

import OpenCC from 'opencc-js/cn2t';

export const convertCnToTaiwan: (text: string) => string = OpenCC.Converter({ from: 'cn', to: 'twp' });

import { useEffect, useMemo, useState } from 'react';

export type RehypePluginList = any[];

const MATH_DELIMITER = /\$\$|^[ \t>]*(?:`{3,}|~{3,})[ \t]*(?:math|latex|tex)(?![\w-])/im;

export const NO_KATEX: RehypePluginList = [];

let _plugins: RehypePluginList | null = null;
let _loadPromise: Promise<RehypePluginList> | null = null;

export function hasMath(markdown: string): boolean {
  return MATH_DELIMITER.test(markdown);
}

export function getKatexPluginsSync(): RehypePluginList | null {
  return _plugins;
}

export function loadKatex(): Promise<RehypePluginList> {
  if (_loadPromise) return _loadPromise;
  _loadPromise = (async (): Promise<RehypePluginList> => {
    try {
      const { katexRehypePlugins } = await import('./katexBundle');
      _plugins = katexRehypePlugins;
    } catch (err) {
      console.error('[katex] failed to load', err);
      _plugins = NO_KATEX;
    }
    return _plugins;
  })();
  return _loadPromise;
}

export function useKatexPlugins(source: string): RehypePluginList {
  const needsMath = useMemo(() => hasMath(source), [source]);
  const [plugins, setPlugins] = useState<RehypePluginList | null>(getKatexPluginsSync);

  useEffect(() => {
    if (!needsMath || plugins) return;
    let active = true;
    void loadKatex().then((loaded) => {
      if (active) setPlugins(loaded);
    });
    return () => { active = false; };
  }, [needsMath, plugins]);

  return needsMath && plugins ? plugins : NO_KATEX;
}

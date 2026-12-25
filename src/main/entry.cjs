const path = require('node:path');

try {
  const { app } = require('electron');
  const nodeModule = require('node:module');
  nodeModule.enableCompileCache(path.join(app.getPath('userData'), 'compile-cache'));
  if (!app.isPackaged) setTimeout(() => nodeModule.flushCompileCache(), 10_000).unref();
} catch {
}

require('./index.js');

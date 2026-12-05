const path = require('node:path');

try {
  const { app } = require('electron');
  require('node:module').enableCompileCache(path.join(app.getPath('userData'), 'compile-cache'));
} catch {
}

require('./index.js');

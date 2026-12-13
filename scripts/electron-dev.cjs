const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

// Windows checkouts with a low integrity label can prevent Chromium from
// starting its sandbox. Use a matching per-user runtime when one is installed.
const { LOCALAPPDATA, ELECTRON_OVERRIDE_DIST_PATH } = process.env;
if (process.platform === 'win32' && LOCALAPPDATA && !ELECTRON_OVERRIDE_DIST_PATH) {
  const { version } = require('electron/package.json');
  const runtime = join(LOCALAPPDATA, 'PersonalWorkspace-Dev', `electron-v${version}-win32-${process.arch}`);
  const marker = join(runtime, 'version');
  if (existsSync(join(runtime, 'electron.exe')) && existsSync(marker) &&
      readFileSync(marker, 'utf8').trim().replace(/^v/, '') === version) {
    process.env.ELECTRON_OVERRIDE_DIST_PATH = runtime;
  }
}

// Preloading this file for the desktop tests only selects the runtime.
if (require.main === module) require('electron/cli.js');

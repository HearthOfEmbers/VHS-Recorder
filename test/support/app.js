'use strict';
// Starts the real app, on its own settings and folders, and drives it.

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');

async function openApp(t, { fake, settings = {}, executablePath } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'vhs-app-'));
  const folder = path.join(home, 'tapes');
  const data = path.join(home, 'data');
  await fs.mkdir(data);
  await fs.writeFile(path.join(data, 'settings.json'), JSON.stringify({ saveFolder: folder, listen: false, ...settings }));

  const flags = [`--user-data-dir=${data}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
  const env = { ...process.env, ...(fake ? { VHS_FAKE: JSON.stringify(fake) } : {}) };
  delete env.NODE_OPTIONS;
  const app = await _electron.launch(executablePath
    ? { executablePath, args: flags, env }
    : { executablePath: require('electron'), args: [...flags, ROOT], env });
  t.after(async () => {
    await app.close();
    await fs.rm(home, { recursive: true, force: true, maxRetries: 5 });
  });
  const page = await app.firstWindow();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  return { app, folder, page, problems };
}

module.exports = { openApp };

'use strict';
// Runs the installed Windows app against devices that Windows itself lists.
// VHS_INSTALLED_APP is the installed program, and VHS_CAMERA and VHS_SOUND are
// the names of the devices to record from.

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { openApp } = require('../support/app');
const { inspect } = require('../support/video');

test('the installed app records from Windows devices', async (t) => {
  const { app, folder, page, problems } = await openApp(t, {
    executablePath: process.env.VHS_INSTALLED_APP,
    settings: { videoName: process.env.VHS_CAMERA, audioName: process.env.VHS_SOUND || null },
  });

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Save a problem report' }).click();
  await page.getByText('Saved on the desktop').waitFor();
  await page.getByRole('button', { name: 'Done' }).click();
  const desktop = await app.evaluate(({ app: electron }) => electron.getPath('desktop'));
  const report = () => fs.readFile(path.join(desktop, 'VHS Recorder report.txt'), 'utf8');
  assert.ok((await report()).includes(process.env.VHS_CAMERA));

  await page.getByRole('heading', { name: 'Ready to record' }).waitFor({ timeout: 60000 }).catch(async (error) => {
    // Show what the app saw, since nobody can look at the screen.
    await page.evaluate(() => window.vhs.report());
    console.log(await page.locator('body').innerText(), await report());
    throw error;
  });
  await page.getByLabel('What’s on this tape?').fill('Windows test');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByText('0:00:08').waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('button', { name: 'Yes, stop and save' }).click();
  await page.getByText('Windows test.mp4').waitFor();

  const film = inspect(path.join(folder, 'Windows test.mp4'));
  console.log(film);
  assert.deepEqual(film.errors, []);
  assert.ok(film.seconds > 6 && film.seconds < 11, `${film.seconds} seconds`);
  assert.match(film.video, /h264.*640x480/);
  if (process.env.VHS_SOUND) assert.match(film.audio, /aac.*48000 Hz, stereo/);
  assert.deepEqual(problems, []);
});

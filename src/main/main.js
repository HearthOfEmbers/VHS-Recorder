'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, powerSaveBlocker, shell, systemPreferences } = require('electron');
const { Recorder } = require('./recorder');
const { Settings } = require('./settings');
const { StickFinder } = require('./stick-finder');

const WINDOWS = process.platform === 'win32';
// A pretend VCR for development. See test/support/fake-stick.js.
const fake = !app.isPackaged && process.env.VHS_FAKE ? JSON.parse(process.env.VHS_FAKE) : null;

let window = null;
let recorder = null;
let finder = null;
let settings = null;
let closing = false;

function ffmpegPath() {
  const program = WINDOWS ? 'ffmpeg.exe' : 'ffmpeg';
  if (app.isPackaged) return path.join(process.resourcesPath, 'ffmpeg', program);
  return path.join(__dirname, '..', '..', 'vendor', `${process.platform}-${process.arch}`, program);
}

function decodePicture(jpeg) {
  const image = nativeImage.createFromBuffer(jpeg);
  return { data: image.toBitmap(), ...image.getSize() };
}

function send(channel, ...values) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, ...values);
}

// Windows treats the stick as a camera and a microphone, and its privacy
// settings can block either one for every desktop app.
function blockedByWindows() {
  if (!WINDOWS || fake) return { camera: false, microphone: false };
  const denied = (kind) => systemPreferences.getMediaAccessStatus(kind) === 'denied';
  return { camera: denied('camera'), microphone: denied('microphone') };
}

function screenState() {
  return {
    ...recorder.state,
    blocked: blockedByWindows(),
    settings: settings.values,
    inputs: recorder.found?.video ? recorder.found.options.inputs.map((input) => input.name) : [],
  };
}

function createRecorder() {
  const ffmpeg = ffmpegPath();
  finder = new StickFinder(ffmpeg);
  const find = fake
    ? require('../../test/support/fake-stick').fakeFinder(fake)
    : (values) => finder.find(values);
  recorder = new Recorder({ ffmpeg, find, decodePicture, settings: settings.values, timings: fake?.timings });

  let awake = null;
  recorder.on('state', (state) => {
    const busy = ['starting', 'recording', 'saving'].includes(state.phase);
    if (busy && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    if (!busy && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
    if (window && !window.isDestroyed()) {
      window.setTitle(state.phase === 'recording' ? 'Recording - VHS Recorder' : 'VHS Recorder');
      if (state.phase === 'saved' && !window.isFocused()) window.flashFrame(true);
    }
    send('state', screenState());
  });
  recorder.on('frame', (jpeg) => {
    if (window && !window.isDestroyed() && !window.isMinimized()) send('frame', jpeg);
  });
  recorder.on('sound', (samples) => {
    if (settings.values.listen) send('sound', samples);
  });
  recorder.on('level', (level) => send('level', level));
}

function createWindow() {
  window = new BrowserWindow({
    width: 1120,
    height: 700,
    minWidth: 900,
    minHeight: 600,
    title: 'VHS Recorder',
    backgroundColor: '#f3efe6',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  window.removeMenu();
  // Otherwise Chromium downloads a dictionary from Google.
  window.webContents.session.setSpellCheckerEnabled(false);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  window.on('close', async (event) => {
    if (closing) return;
    event.preventDefault();
    if (recorder.state.phase === 'recording') {
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        title: 'Still recording',
        message: 'The tape is still being recorded.',
        detail: 'If you close now, the tape is saved up to this point.',
        buttons: ['Keep recording', 'Save and close'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (response === 0) return;
    }
    closing = true;
    await recorder.close();
    window.destroy();
  });
}

async function saveReport() {
  const home = os.homedir();
  const details = {
    app: app.getVersion(),
    windows: os.version(),
    release: os.release(),
    state: recorder.state,
    settings: settings.values,
    blocked: blockedByWindows(),
    workingSource: recorder.workingSource,
    measuredRate: recorder.measuredRate,
  };
  const log = recorder.capture ? recorder.capture.log : recorder.lastLog;
  const text = [
    'VHS Recorder problem report',
    JSON.stringify(details, null, 2),
    '=== Devices',
    await finder.report(),
    '=== Ways of opening the stick that failed',
    ...recorder.refusals,
    '=== Last recording program output',
    ...log,
  ].join('\n').replaceAll(JSON.stringify(home).slice(1, -1), '~').replaceAll(home, '~');
  const file = path.join(app.getPath('desktop'), 'VHS Recorder report.txt');
  await fs.writeFile(file, text);
  shell.showItemInFolder(file);
  return file;
}

function handleRequests() {
  const handle = (name, action) => ipcMain.handle(name, (_event, ...values) => action(...values));
  handle('get-state', () => screenState());
  handle('start', () => recorder.startRecording());
  handle('stop', () => recorder.stopRecording());
  handle('again', () => recorder.watch());
  handle('set-name', (name) => { recorder.name = String(name); });
  handle('devices', async () => {
    const found = recorder.found;
    const devices = found ? found.devices : await finder.list();
    return { video: devices.video.map((d) => d.name), audio: devices.audio.map((d) => d.name) };
  });
  handle('set-settings', (changes) => {
    settings.update(changes);
    if (['videoName', 'audioName', 'cable', 'standard'].some((key) => key in changes)) recorder.reopen();
    send('state', screenState());
  });
  handle('choose-folder', async () => {
    const { filePaths } = await dialog.showOpenDialog(window, {
      title: 'Where should tapes be saved?',
      defaultPath: settings.values.saveFolder,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!filePaths[0]) return;
    settings.update({ saveFolder: filePaths[0] });
    recorder.set({ badFolder: false, hoursLeft: await recorder.hoursLeft() });
  });
  handle('watch-saved', () => recorder.state.saved && shell.openPath(recorder.state.saved.file));
  handle('show-saved', () => recorder.state.saved && shell.showItemInFolder(recorder.state.saved.file));
  handle('open-folder', async () => {
    await fs.mkdir(settings.values.saveFolder, { recursive: true });
    return shell.openPath(settings.values.saveFolder);
  });
  handle('open-privacy', (kind) => shell.openExternal(`ms-settings:privacy-${kind === 'microphone' ? 'microphone' : 'webcam'}`));
  handle('report', () => saveReport());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    settings = new Settings(path.join(app.getPath('userData'), 'settings.json'), {
      saveFolder: path.join(app.getPath('videos'), 'VHS Tapes'),
      stopAtEnd: true,
      listen: true,
      videoName: null,
      audioName: null,
      cable: 'composite',
      standard: 'ntsc',
    });
    createRecorder();
    handleRequests();
    createWindow();
    recorder.begin();
  });
}

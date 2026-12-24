'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ask = (channel) => (...values) => ipcRenderer.invoke(channel, ...values);
const listen = (channel) => (callback) => ipcRenderer.on(channel, (_event, value) => callback(value));

contextBridge.exposeInMainWorld('vhs', {
  getState: ask('get-state'),
  start: ask('start'),
  stop: ask('stop'),
  again: ask('again'),
  setName: ask('set-name'),
  devices: ask('devices'),
  setSettings: ask('set-settings'),
  chooseFolder: ask('choose-folder'),
  watchSaved: ask('watch-saved'),
  showSaved: ask('show-saved'),
  openFolder: ask('open-folder'),
  openPrivacy: ask('open-privacy'),
  report: ask('report'),
  onState: listen('state'),
  onFrame: listen('frame'),
  onSound: listen('sound'),
  onLevel: listen('level'),
});

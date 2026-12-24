'use strict';
// Runs the app with a pretend VCR, for working on it without the USB stick.

const { spawn } = require('node:child_process');

const fake = process.argv[2] || '{"play":60,"then":"blue","timings":{"endAfterMs":10000}}';
spawn(require('electron'), ['.', ...process.argv.slice(3)], { stdio: 'inherit', env: { ...process.env, VHS_FAKE: fake } });

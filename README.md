# VHS Recorder

A simple Windows app that turns VHS tapes into video files, using a VCR and an
RCA to USB capture stick. Each tape becomes one MP4 file in the **VHS Tapes**
folder inside **Videos**.

![The app while recording a tape](docs/recording.png)

## Using it

1. Connect the yellow, white and red cables to the sockets marked OUT on the
   VCR, and push the USB stick into the computer.
2. Rewind the tape and type what's on it.
3. Click **Start recording**, then press Play on the VCR.

When the tape ends, the app notices the empty picture and stops by itself after
five minutes. The box above the button turns that off.

If something isn't working, open **Settings** and choose **Save a problem
report to the desktop**. The report lists the devices Windows can see and what
went wrong.

## Installing it

Run `VHS-Recorder-Setup.exe`. The app isn't signed with a paid certificate, so
Windows may show "Windows protected your PC". Click **More info**, then **Run
anyway**.

## Which sticks work

The app uses any stick that Windows sees as a video device. Most cheap ones
need no driver. If the stick came with a driver on a CD and the app keeps
saying "Plug in the USB stick", install that driver first.

Sticks with the MacroSilicon chip ("AV TO USB2.0") describe their stereo sound
wrongly to Windows. The app corrects this.

## Working on the app

It is an Electron app. All capturing is done by
[ffmpeg](https://ffmpeg.org), which runs as a separate program and is
downloaded by a script.

```sh
npm install
npm run ffmpeg       # download ffmpeg for this computer
npm run start:fake   # run with a pretend VCR, on Windows or Linux
npm start            # run with a real stick, on Windows

npm test             # quick tests
npm run test:engine  # record pretend tapes and check the files
npm run test:app     # click through the real app
npm run dist         # build the installer, on Windows
```

`src/main/recorder.js` is the place to start reading. It finds the stick, runs
the preview, records and saves. `src/main/ffmpeg-args.js` holds the ffmpeg
command.

ffmpeg is licensed under the GPL, version 3 or later. See
`build/FFMPEG-LICENSE.txt`.

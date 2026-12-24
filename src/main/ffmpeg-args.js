'use strict';
// Builds the ffmpeg command. One ffmpeg process reads the stick and sends a
// small preview (pictures on stdout, sound on pipe 3) back to the app. While
// recording, the same process also writes the video file.

const { MACROSILICON, pickFormat, pickFrameRate, pickInput, vendorOf } = require('./devices');

const MONITOR_RATE = 48000;

// The common MacroSilicon chip tells Windows it sends one channel at 96 kHz,
// but really sends left and right samples in turn at 48 kHz. Adding and
// subtracting the two halves of that signal gives the proper stereo back. On a
// stick that really is mono it does no harm: both sides get the same sound.
const UNTANGLE_STEREO = [
  'aeval=val(0)|val(0)*(1-2*mod(n\\,2)):c=stereo',
  `aresample=${MONITOR_RATE}:async=1000:first_pts=0`,
  'pan=stereo|c0=c0+c1|c1=c0-c1',
].join(',');
const PLAIN_SOUND = `aresample=${MONITOR_RATE}:async=1000:first_pts=0,aformat=channel_layouts=stereo`;

// Each list entry is one way to open the stick, from best to most basic. If a
// stick refuses one, the app moves on to the next.
function stickSources({ video, audio, options, settings }) {
  const name = (device) => device.id || device.name;
  const buffer = ['-f', 'dshow', '-rtbufsize', '256M'];
  const input = pickInput(options.inputs, settings.cable);
  const cable = input ? ['-crossbar_video_input_pin_number', String(input.pin)] : [];
  const both = audio ? `video=${name(video)}:audio=${name(audio)}` : `video=${name(video)}`;

  const format = pickFormat(options.formats, settings.standard);
  const size = format
    ? [`-${format.kind}`, format.value, '-video_size', `${format.width}x${format.height}`]
    : [];
  const rate = format ? ['-framerate', String(pickFrameRate(format, settings.standard))] : [];
  const tangled = Boolean(audio) && vendorOf(video) === MACROSILICON;

  // Ask for sound in small pieces, or it reaches the app half a second at a time.
  const pieces = audio ? ['-audio_buffer_size', '50'] : [];
  const sound = (hertz, channels) => ['-sample_rate', hertz, '-channels', channels, '-sample_size', '16'];

  const sources = [];
  const add = (args, details) => sources.push({ args, hasSound: Boolean(audio), untangle: false, ...details });
  if (tangled) {
    add([...buffer, ...cable, ...size, ...rate, ...pieces, ...sound('96000', '1'), '-i', both], { untangle: true });
  }
  if (audio) add([...buffer, ...cable, ...size, ...rate, ...pieces, ...sound('48000', '2'), '-i', both]);
  add([...buffer, ...cable, ...size, ...rate, ...pieces, '-i', both]);
  add([...buffer, ...cable, ...size, '-i', both]);
  add([...buffer, '-i', both]);
  if (audio) add([...buffer, ...cable, ...size, '-i', `video=${name(video)}`], { hasSound: false });
  return sources;
}

function captureArgs({ source, standard, frameRate, recordTo }) {
  const size = standard === 'pal' ? '768:576' : '640:480';
  // VHS pictures come as two interleaved halves. idet spots them and bwdif
  // joins them up, so moving things don't get comb-like edges.
  const picture = [
    'idet',
    'bwdif=mode=send_frame:parity=auto:deint=interlaced',
    ...(recordTo ? [`fps=${frameRate}`] : []),
    `scale=${size}:flags=bicubic`,
    'setsar=1',
  ].join(',');

  const graph = [];
  if (recordTo) graph.push(`[0:v]${picture},split=2[film][look]`, '[film]format=yuv420p[filmout]');
  else graph.push(`[0:v]${picture}[look]`);
  graph.push('[look]scale=640:480:out_range=pc,format=yuvj420p[lookout]');
  if (source.hasSound) {
    const sound = source.untangle ? UNTANGLE_STEREO : PLAIN_SOUND;
    if (recordTo) graph.push(`[0:a]${sound},asplit=2[tape][listen]`);
    else graph.push(`[0:a]${sound}[listen]`);
  }

  const args = ['-hide_banner', '-nostats', '-y', ...source.args, '-filter_complex', graph.join(';')];
  if (recordTo) {
    args.push('-map', '[filmout]');
    if (source.hasSound) args.push('-map', '[tape]', '-c:a', 'aac', '-b:a', '160k');
    args.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '8M', '-bufsize', '16M', '-g', '60',
      // Writes the file in small finished pieces, so a crash or power cut
      // only loses the last few seconds.
      '-movflags', '+hybrid_fragmented', '-f', 'mp4', recordTo,
    );
  }
  args.push(
    '-map', '[lookout]', '-c:v', 'mjpeg', '-q:v', '4',
    // Pass on every picture as it comes. Without the fine clock, pictures that
    // arrive faster than the stick promised are refused.
    '-fps_mode', 'passthrough', '-enc_time_base', '1:90000',
    '-f', 'image2pipe', '-flush_packets', '1', 'pipe:1',
  );
  if (source.hasSound) args.push('-map', '[listen]', '-c:a', 'pcm_s16le', '-f', 's16le', '-flush_packets', '1', 'pipe:3');
  return args;
}

module.exports = { MONITOR_RATE, captureArgs, stickSources };

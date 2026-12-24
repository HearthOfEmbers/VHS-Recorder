'use strict';
// Stands in for a VCR and capture stick, so the app can be run and tested on a
// computer that has neither. The fake tape plays for `play` seconds and then
// shows what a VCR shows at the end of a tape.

const ENDINGS = {
  blue: 'color=c=0x1020c0:s=720x480:r=30000/1001',
  black: 'color=c=black:s=720x480:r=30000/1001',
  snow: "nullsrc=s=720x480:r=30000/1001,geq=lum='random(1)*255':cb=128:cr=128",
};

function fakeFinder({ play = 3600, then = 'blue', scene = 'testsrc2=s=720x480:r=30000/1001', unplugAfter, appearsAfter = 0, maybe = [], sound = true } = {}) {
  const startedAt = Date.now();
  const graph = [
    `${scene},setpts=PTS-STARTPTS,trim=duration=${play},format=yuv420p,setsar=1[playing]`,
    `${ENDINGS[then]},format=yuv420p,setsar=1[after]`,
    '[playing][after]concat=n=2:v=1:a=0[out0]',
    `aevalsrc='0.2*sin(2*PI*440*t)|0.2*sin(2*PI*660*t)':s=48000:d=${play}[tone]`,
    'anullsrc=r=48000:cl=stereo[silence]',
    '[tone][silence]concat=n=2:v=0:a=1[out1]',
  ].join(';');
  const args = ['-re', ...(unplugAfter ? ['-t', String(unplugAfter)] : []), '-f', 'lavfi', '-i', graph];
  return async () => {
    if (Date.now() - startedAt < appearsAfter * 1000) return { video: null, devices: { video: [], audio: [] }, maybe };
    return {
      video: { name: 'AV TO USB2.0', id: null },
      audio: sound ? { name: 'Digital Audio Interface (AV TO USB2.0)', id: null } : null,
      devices: { video: [{ name: 'AV TO USB2.0' }], audio: [{ name: 'Digital Audio Interface (AV TO USB2.0)' }, { name: 'Microphone Array (Realtek Audio)' }] },
      options: { formats: [], inputs: [] },
      sources: [{ args, hasSound: sound, untangle: false }],
    };
  };
}

module.exports = { fakeFinder };

// Crewdesk's chiptune alert sounds, synthesized from scratch (original melodies: arpeggios and scales, no game's
// tunes) and encoded to MP3 with lamejs. Usage (lamejs isn't kept here: npm install lamejs@1.2.1 in any folder):
//   node tools/make-sounds.js <that folder>/node_modules/lamejs mods/crewdesk/sounds
const path = require("path");
const fs = require("fs");
// lamejs 1.2.1's Node build expects these as globals (known bug)
const LAME = path.resolve(process.argv[2]);
global.MPEGMode = require(path.join(LAME, "src/js/MPEGMode.js"));
global.Lame = require(path.join(LAME, "src/js/Lame.js"));
global.BitStream = require(path.join(LAME, "src/js/BitStream.js"));
const lamejs = require(LAME);
const OUT = path.resolve(process.argv[3]);
const RATE = 44100;

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);       // MIDI number → Hz
const N = { C3: 48, G3: 55, C4: 60, E4: 64, G4: 67, C5: 72, D5: 74, E5: 76, F5: 77, G5: 79, A5: 81, B5: 83, C6: 84, D6: 86, E6: 88, G6: 91 };

function render(seconds, voices, echo) {
  const len = Math.ceil(seconds * RATE);
  const buf = new Float32Array(len);
  for (const v of voices) {
    const f = NOTE(N[v.n] ?? v.n), s0 = Math.floor(v.at * RATE), n = Math.floor(v.dur * RATE);
    const rel = Math.floor(0.04 * RATE), att = Math.floor(0.004 * RATE);
    for (let i = 0; i < n + rel && s0 + i < len; i++) {
      const t = i / RATE, ph = (t * f) % 1;
      const wave = v.wave === "tri" ? 4 * Math.abs(ph - 0.5) - 1 : ph < (v.duty ?? 0.25) ? 1 : -1;
      // attack, a gentle decay to 70%, then the release after the note's length
      let env = i < att ? i / att : 0.7 + 0.3 * Math.exp(-(i - att) / (0.06 * RATE));
      if (i >= n) env *= 1 - (i - n) / rel;
      buf[s0 + i] += wave * env * (v.vol ?? 0.3);
    }
  }
  if (echo) {
    const d = Math.floor(echo.delay * RATE);
    for (let i = len - 1; i >= d; i--) buf[i] += buf[i - d] * echo.gain;
  }
  // fade the very end, soft-clip, to 16-bit
  const pcm = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const fade = Math.min(1, (len - i) / (0.02 * RATE));
    pcm[i] = Math.round(Math.tanh(buf[i] * 1.2) * fade * 0.85 * 32767);
  }
  return pcm;
}

function mp3(name, pcm) {
  const enc = new lamejs.Mp3Encoder(1, RATE, 128);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) {
    const b = enc.encodeBuffer(pcm.subarray(i, i + 1152));
    if (b.length) parts.push(Buffer.from(b));
  }
  const end = enc.flush();
  if (end.length) parts.push(Buffer.from(end));
  const file = path.join(OUT, `${name}.mp3`);
  fs.writeFileSync(file, Buffer.concat(parts));
  console.log(`${file}  ${(pcm.length / RATE).toFixed(2)}s  ${fs.statSync(file).size} bytes`);
}

fs.mkdirSync(OUT, { recursive: true });
const seq = (notes, start, step, opts = {}) => notes.map((n, i) => ({ n, at: start + i * step, dur: opts.dur ?? step * 0.9, ...opts }));

// awaiting command: a bright two-note "!" chime with a short echo
mp3("chime", render(0.75, [
  { n: "B5", at: 0, dur: 0.08, vol: 0.28 },
  { n: "E6", at: 0.09, dur: 0.26, vol: 0.3 },
  { n: "E5", at: 0.09, dur: 0.26, vol: 0.12, duty: 0.5 },
], { delay: 0.13, gain: 0.35 }));

// awaiting command, urgent: three quick beeps and a high note
mp3("alarm", render(0.8, [
  ...seq(["A5", "A5", "A5"], 0, 0.11, { dur: 0.06, duty: 0.5, vol: 0.26 }),
  { n: "D6", at: 0.35, dur: 0.22, duty: 0.25, vol: 0.3 },
  { n: "D5", at: 0.35, dur: 0.22, duty: 0.5, vol: 0.12 },
], { delay: 0.09, gain: 0.25 }));

// victory: a quick rising arpeggio, then a held major chord over a triangle bass
mp3("fanfare", render(1.5, [
  ...seq(["C5", "E5", "G5", "C6"], 0, 0.085, { vol: 0.26 }),
  { n: "G5", at: 0.42, dur: 0.11, vol: 0.26 },
  { n: "C6", at: 0.56, dur: 0.6, vol: 0.3 },
  { n: "E5", at: 0.56, dur: 0.6, vol: 0.14, duty: 0.5 },
  { n: "G4", at: 0.56, dur: 0.6, vol: 0.1, duty: 0.5 },
  { n: "C3", at: 0, dur: 0.34, wave: "tri", vol: 0.35 },
  { n: "G3", at: 0.42, dur: 0.11, wave: "tri", vol: 0.35 },
  { n: "C3", at: 0.56, dur: 0.6, wave: "tri", vol: 0.38 },
], { delay: 0.12, gain: 0.2 }));

// level up: a fast scale run to a sparkling two-note top
mp3("levelup", render(1.0, [
  ...seq(["C5", "D5", "E5", "F5", "G5", "A5", "B5"], 0, 0.045, { vol: 0.24 }),
  { n: "C6", at: 0.32, dur: 0.34, vol: 0.28 },
  { n: "G6", at: 0.32, dur: 0.34, vol: 0.1, duty: 0.125 },
  { n: "C4", at: 0.32, dur: 0.34, wave: "tri", vol: 0.32 },
], { delay: 0.1, gain: 0.3 }));

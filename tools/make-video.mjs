// Turns the capture (test-results/video: frames, events, config) into docs/media/demo.mp4.
//   1. the frames, each held for the time it was on screen, become a silent 1920x1080 30 fps H.264 video;
//   2. sound effects are placed at the logged event times over music, both synthesized by this script (Ukiyo Duels has
//      no audio of its own, so nothing here has a third-party source), faded in and out, then loudness-normalized to
//      about -14 LUFS;
//   3. both are joined with AAC audio, and the facts are checked and printed (length, size, codecs, loudness).
// Copied from Stud Swap's pipeline; Ukiyo's changes are the synthesized effects (SFX) and the koto score.
// Everything about the game is in the capture's config.json. Run it through `npm run video`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'test-results/video/');
const MEDIA = join(ROOT, 'docs/media/');
const SR = 44100;

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${(r.stderr || '').split('\n').slice(-25).join('\n')}`);
  return r;
}
const ff = (args) => run('ffmpeg', ['-hide_banner', '-y', '-loglevel', 'error', ...args]);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

/** A 16-bit stereo wav of the two channels, scaled so the loudest sample sits at `peak`. */
function wav(L, R, peak) {
  const n = L.length;
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(L[i]), Math.abs(R[i]));
  const g = top ? peak / top : 1;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), 46 + i * 4);
  }
  return buf;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0) / 4294967296);
}

/** A plucked string (Karplus-Strong): a burst of noise through a tuned, slightly damped delay line. Bright at the
 *  attack and mellowing as it rings, which is what makes it read as a koto rather than a synth tone. */
function koto(out, t0, midi, vel, pan, rnd, ring = 1.6) {
  const [L, R] = out;
  const p = Math.max(2, Math.round(SR / hz(midi)));
  const line = new Float32Array(p);
  for (let i = 0; i < p; i++) line[i] = rnd() * 2 - 1;
  const i0 = Math.floor(t0 * SR);
  const len = Math.floor(ring * SR);
  const damp = 0.996;
  let prev = 0;
  for (let i = 0; i < len && i0 + i < L.length; i++) {
    const k = i % p;
    const x = line[k];
    line[k] = damp * 0.5 * (x + line[(k + 1) % p]);
    // a touch of the attack's pick noise, then the string
    const v = (x + (prev - x) * 0.3) * vel * Math.min(1, i / 40);
    prev = x;
    L[i0 + i] += v * (1 - pan);
    R[i0 + i] += v * (1 + pan);
  }
}

/** A taiko: a low skin that drops in pitch as it decays, with a soft slap of noise on top. */
function taiko(out, t0, vel, rnd, size = 1) {
  const [L, R] = out;
  const i0 = Math.floor(t0 * SR);
  const len = Math.floor(0.7 * SR);
  let ph = 0;
  let lp = 0;
  for (let i = 0; i < len && i0 + i < L.length; i++) {
    const t = i / SR;
    const f = (58 + 70 * Math.exp(-t * 18)) / size;
    ph += (2 * Math.PI * f) / SR;
    lp += 0.08 * ((rnd() * 2 - 1) - lp);
    const v = (Math.sin(ph) * Math.exp(-t * 6.5) + lp * 1.6 * Math.exp(-t * 40)) * Math.min(1, t / 0.002) * vel;
    L[i0 + i] += v; R[i0 + i] += v;
  }
}

/** A temple gong: inharmonic partials with long, staggered decays. */
function gong(out, t0, vel) {
  const [L, R] = out;
  const parts = [[1, 1, 1.1], [1.48, 0.6, 1.5], [2.0, 0.45, 1.9], [2.76, 0.35, 2.4], [3.43, 0.25, 3.2], [4.12, 0.15, 4]];
  const i0 = Math.floor(t0 * SR);
  const len = Math.floor(3.6 * SR);
  for (let i = 0; i < len && i0 + i < L.length; i++) {
    const t = i / SR;
    let v = 0;
    for (const [r, a, d] of parts) v += a * Math.sin(2 * Math.PI * 98 * r * t + Math.sin(2 * Math.PI * 0.7 * t) * 0.4) * Math.exp(-t * d);
    v *= Math.min(1, t / 0.006) * vel;
    L[i0 + i] += v * 0.95; R[i0 + i] += v;
  }
}

/** A short knock of wood (a dice face or a tap): a resonant ping with a click on its front. */
function knock(out, t0, f, vel, rnd, decay = 60) {
  const [L, R] = out;
  const i0 = Math.floor(t0 * SR);
  const len = Math.floor(0.09 * SR);
  for (let i = 0; i < len && i0 + i < L.length; i++) {
    const t = i / SR;
    const v = (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 2.7 * t) + (rnd() * 2 - 1) * Math.exp(-t * 900)) * Math.exp(-t * decay) * vel;
    L[i0 + i] += v; R[i0 + i] += v;
  }
}

/** The effects, by name: each a function of a fresh pair of buffers. */
const SFX = {
  pluck: { s: 1.4, make: (o, r) => { koto(o, 0, 76, 1, 0, r); koto(o, 0.07, 83, 0.6, 0, r); } },
  pluckLow: { s: 1.4, make: (o, r) => { koto(o, 0, 64, 1, 0, r); koto(o, 0.06, 71, 0.55, 0, r); } },
  tick: { s: 0.12, make: (o, r) => knock(o, 0, 1500, 1, r, 70) },
  // four knocks that come quicker and quieter, then the last, louder one at 0.34 s: the die settles
  rattle: { s: 0.45, make: (o, r) => [[0, 0.55], [0.1, 0.5], [0.18, 0.45], [0.25, 0.4], [0.34, 1]].forEach(([t, v], i) => knock(o, t, 900 + 140 * i, v, r, 55)) },
  taiko: { s: 0.75, make: (o, r) => taiko(o, 0, 1, r) },
  gong: { s: 3.7, make: (o, r) => { taiko(o, 0, 0.8, r, 1.3); gong(o, 0.01, 0.9); koto(o, 0.25, 64, 0.5, -0.3, r, 2.5); koto(o, 0.45, 71, 0.45, 0.3, r, 2.5); koto(o, 0.65, 76, 0.5, 0, r, 3); } },
};
function synthSfx(name) {
  const def = SFX[name];
  if (!def) throw new Error(`no synthesized sound named ${name}`);
  const n = Math.floor(def.s * SR);
  const out = [new Float32Array(n), new Float32Array(n)];
  def.make(out, makeRng(name.length * 977));
  return wav(out[0], out[1], 0.9);
}

// ---- music: koto phrases in the in scale over a soft taiko pulse, synthesized here ----
function synthMusic(seconds, { bpm, root, seed }) {
  const rnd = makeRng(seed);
  const n = Math.floor(seconds * SR);
  const out = [new Float32Array(n), new Float32Array(n)];
  const beat = 60 / bpm;
  // the in scale (miyako-bushi): root, minor second, fourth, fifth, minor sixth
  const IN = [0, 1, 5, 7, 8];
  const note = (deg) => 64 + root - 4 + IN[((deg % 5) + 5) % 5] + 12 * Math.floor(deg / 5);
  // a phrase is 8 eighth-notes, -1 a rest; the four phrases make an 8-bar loop with a call and an answer
  const phrases = [
    [5, -1, 6, 7, -1, 6, 5, -1],
    [4, -1, 3, 4, 5, -1, -1, -1],
    [7, -1, 8, 7, 6, -1, 5, 6],
    [4, 3, -1, 1, 0, -1, -1, -1],
  ];
  const bars = Math.ceil(seconds / (beat * 4));
  for (let b = 0; b < bars; b++) {
    const t = b * 4 * beat;
    const ph = phrases[Math.floor(b / 2) % 4];
    const half = b % 2;
    for (let e = 0; e < 4; e++) {
      const deg = ph[half * 4 + e];
      if (deg >= 0) koto(out, t + e * beat, note(deg), e === 0 ? 0.5 : 0.38, (rnd() - 0.5) * 0.5, rnd);
    }
    // the low strings: root on the bar, the fifth on beat three
    koto(out, t, note(-5), 0.45, -0.2, rnd, 2.2);
    koto(out, t + 2 * beat, note(-2), 0.3, 0.2, rnd, 1.8);
    // the taiko pulse: a soft hit on one, a ghost on the and of two, a hit on three
    taiko(out, t, 0.55, rnd);
    taiko(out, t + 1.5 * beat, 0.22, rnd);
    taiko(out, t + 2 * beat, 0.4, rnd);
  }
  return wav(out[0], out[1], 0.6);
}

// ---- main ----
const cfg = JSON.parse(readFileSync(join(OUT, 'config.json'), 'utf8'));
const { t0, end, frames } = JSON.parse(readFileSync(join(OUT, 'frames.json'), 'utf8'));
const raw = JSON.parse(readFileSync(join(OUT, 'events.json'), 'utf8'));
// jump cuts: what happened inside a cut is left out of the picture and the sound, and everything after moves up
const cuts = raw.cuts ?? [];
const inCut = (t) => cuts.some((c) => t >= c.from && t <= c.to);
const mapT = (t) => t - cuts.reduce((sum, c) => sum + (t >= c.to ? c.to - c.from : t > c.from ? t - c.from : 0), 0);
const events = raw.events.filter((e) => !inCut(e.t)).map((e) => ({ ...e, t: mapT(e.t) }));
const beats = raw.beats.map((b) => ({ ...b, t: mapT(b.t) }));
const duration = mapT(end - t0);
mkdirSync(MEDIA, { recursive: true });
mkdirSync(join(OUT, 'sfx'), { recursive: true });

// 1. the silent video: each frame is held until the next one arrived
const kept = frames.filter((f) => !inCut(f.ts - t0)).map((f) => ({ file: f.file, t: mapT(f.ts - t0) }));
const list = kept.map((f, i) => {
  const next = i + 1 < kept.length ? kept[i + 1].t : duration;
  return `file '${join(OUT, f.file)}'\nduration ${Math.max(0.001, next - f.t).toFixed(4)}`;
});
list.push(`file '${join(OUT, kept.at(-1).file)}'`);
writeFileSync(join(OUT, 'list.txt'), list.join('\n') + '\n');
ff(['-f', 'concat', '-safe', '0', '-i', join(OUT, 'list.txt'), '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-maxrate', '6M', '-bufsize', '12M', '-movflags', '+faststart', join(OUT, 'silent.mp4')]);

// 2. the sound: the effects at the logged times, over the music
const used = new Set();
const turn = {};
const placed = [];
for (const ev of events) {
  const rule = cfg.sfx[ev.type];
  if (!rule) continue;
  for (const r of Array.isArray(rule) ? rule : [rule]) {
    turn[ev.type] = (turn[ev.type] ?? -1) + 1;
    const name = r.files[turn[ev.type] % r.files.length];
    used.add(name);
    placed.push({ name, at: ev.t + (r.delay ?? 0), volume: r.volume, semi: (r.semi ?? 0) + (Number(ev.data?.semi) || 0), type: ev.type });
  }
}
for (const name of used) writeFileSync(join(OUT, `sfx/${name}.wav`), synthSfx(name));
const total = duration + 0.4;
writeFileSync(join(OUT, 'music.wav'), synthMusic(total + 1, cfg.music));
writeFileSync(join(OUT, 'sfx-placed.json'), JSON.stringify(placed, null, 1));

const names = [...used];
const inputs = ['-i', join(OUT, 'music.wav'), ...names.flatMap((n) => ['-i', join(OUT, `sfx/${n}.wav`)])];
const uses = Object.fromEntries(names.map((n) => [n, placed.filter((p) => p.name === n).length]));
const graph = [];
names.forEach((n, i) => {
  const k = uses[n];
  graph.push(`[${i + 1}:a]asplit=${k}${Array.from({ length: k }, (_, j) => `[${n}_${j}]`).join('')}`);
});
const seen = {};
const labels = [];
placed.forEach((p, j) => {
  const idx = (seen[p.name] = (seen[p.name] ?? -1) + 1);
  const pitch = p.semi ? `asetrate=${Math.round(SR * 2 ** (p.semi / 12))},aresample=${SR},` : '';
  const ms = Math.max(0, Math.round(p.at * 1000));
  graph.push(`[${p.name}_${idx}]aformat=sample_rates=${SR}:channel_layouts=stereo,${pitch}volume=${p.volume},adelay=${ms}|${ms}[s${j}]`);
  labels.push(`[s${j}]`);
});
graph.push(`[0:a]atrim=duration=${total.toFixed(3)},afade=t=in:st=0:d=1.5,afade=t=out:st=${(total - 2.5).toFixed(3)}:d=2.5,volume=0.22[m]`);
graph.push(`[m]${labels.join('')}amix=inputs=${labels.length + 1}:normalize=0:duration=first,atrim=duration=${total.toFixed(3)}[mix]`);
ff([...inputs, '-filter_complex', graph.join(';'), '-map', '[mix]', '-c:a', 'pcm_s16le', join(OUT, 'raw-mix.wav')]);
// the effects alone, for checking that each lands on its event (compare with sfx-placed.json)
ff([...inputs, '-filter_complex', [...graph.slice(0, -2), `${labels.join('')}amix=inputs=${labels.length}:normalize=0,atrim=duration=${total.toFixed(3)}[mix]`].join(';'), '-map', '[mix]', '-c:a', 'pcm_s16le', join(OUT, 'sfx-stem.wav')]);

// loudness: measure, then apply the measured values (two-pass loudnorm), to about -14 LUFS with a limiter near -3 dBFS so the AAC encode stays under -1
const target = 'I=-12.6:TP=-2.5:LRA=11';
const probe = run('ffmpeg', ['-hide_banner', '-nostats', '-i', join(OUT, 'raw-mix.wav'), '-af', `loudnorm=${target}:print_format=json`, '-f', 'null', '-']).stderr;
const m = JSON.parse(probe.slice(probe.lastIndexOf('{'), probe.lastIndexOf('}') + 1));
ff(['-i', join(OUT, 'raw-mix.wav'), '-af',
  `loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,alimiter=limit=0.55:level=false,aresample=${SR}`,
  '-c:a', 'pcm_s16le', join(OUT, 'mix.wav')]);

// 3. the joined file
const outFile = join(MEDIA, 'demo.mp4');
ff(['-i', join(OUT, 'silent.mp4'), '-i', join(OUT, 'mix.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', outFile]);

// ---- the facts ----
const info = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', outFile]).stdout);
const v = info.streams.find((x) => x.codec_type === 'video');
const a = info.streams.find((x) => x.codec_type === 'audio');
const loud = run('ffmpeg', ['-hide_banner', '-nostats', '-i', outFile, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr;
const sum = loud.slice(loud.lastIndexOf('Summary:'));
const grab = (re) => (re.exec(sum) ?? [])[1];
const mb = (statSync(outFile).size / 1e6).toFixed(1);
const facts = {
  duration: Number(info.format.duration).toFixed(1), size_mb: mb, video: `${v.codec_name} ${v.width}x${v.height} ${v.avg_frame_rate}`, audio: `${a.codec_name} ${a.sample_rate} Hz`,
  integrated_lufs: grab(/I:\s+(-?[\d.]+) LUFS/),
  true_peak_dbfs: grab(/Peak:\s+(-?[\d.]+) dBFS/),
};
console.log(JSON.stringify(facts, null, 1));
writeFileSync(join(OUT, 'facts.json'), JSON.stringify(facts, null, 1));

// ---- contact sheet: one frame in each beat ----
const picks = beats.map((b, i) => ({ name: b.name, t: Math.min(b.t + b.sample, (beats[i + 1]?.t ?? duration) - 0.3, duration - 0.2) }));
picks.forEach((p, i) => ff(['-ss', p.t.toFixed(2), '-i', outFile, '-frames:v', '1', '-q:v', '2', join(OUT, `beat${String(i).padStart(2, '0')}.jpg`)]));
const cols = 3;
ff(['-framerate', '1', '-i', join(OUT, 'beat%02d.jpg'), '-vf', `scale=640:360,tile=${cols}x${Math.ceil(picks.length / cols)}`, '-frames:v', '1', '-q:v', '2', join(OUT, 'contact-sheet.jpg')]);
console.log(`contact sheet: ${join(OUT, 'contact-sheet.jpg')} (${picks.map((p) => `${p.name}@${p.t.toFixed(1)}s`).join(', ')})`);

// ---- the words that go with it ----
writeFileSync(join(MEDIA, 'YOUTUBE.md'),
  `# YouTube\n\n**Title** (under 100 characters)\n\n${cfg.youtube.title}\n\n**Description**\n\n${cfg.youtube.description}\n\n**Tags**\n\n${cfg.youtube.tags.join(', ')}\n\n**File:** demo.mp4 (${facts.duration} s, ${mb} MB, ${facts.video}, ${facts.audio}, ${facts.integrated_lufs} LUFS)\n`);
writeFileSync(join(MEDIA, 'CREDITS.md'),
  `# Video credits\n\n- **Music:** synthesized by \`tools/make-video.mjs\` (its \`synthMusic\`: koto-like plucked strings in the in scale over a soft taiko pulse, ${cfg.music.bpm} bpm, seed ${cfg.music.seed}). Our own work, no third-party source and no license to carry.\n- **Sound effects:** ${cfg.sfxCredit}\n- **Art, fonts and the game:** the game's own: its card art and fighter portraits (from the Ukiyo Duels web game, see README.md), Lilita One and Fredoka (SIL Open Font License, via Fontsource). The feed page is drawn for this video and uses no logo, mascot or wordmark of Reddit.\n`);

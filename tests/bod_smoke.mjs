import assert from 'node:assert/strict';
import { DEFAULT_COIN_HEADS_SFX, DEFAULT_COIN_TAILS_SFX, playBoundaryOfDeathSfx, stopBoundaryOfDeathSfx } from '../scripts/vfx/shi-bod-sfx.mjs';
import { save, damage } from '../scripts/utils.mjs';
import { registerShi, rollBoundaryOfDeath } from '../scripts/automations/npc-shi.mjs';
import { COIN_HEADS_SHEET_PATH, COIN_TAILS_SHEET_PATH, bodBinaryBits, playBoundaryOfDeathVfx, stopBoundaryOfDeathVfx } from '../scripts/vfx/shi-bod-vfx.mjs';
import { computeBodCoinAnim, computeBodGeometry, computeBodTimeline, sanitizeBodConfig, getBodConfig, extractBodWorldConfig } from '../scripts/vfx/shi-bod-config.mjs';

assert.deepEqual(computeBodCoinAnim(650), { delayMs: 17, durationMs: 766 });
assert.deepEqual(computeBodCoinAnim(1050), { delayMs: 417, durationMs: 766 });
assert.deepEqual(computeBodCoinAnim(300), { delayMs: 0, durationMs: 363 });
assert.equal(COIN_HEADS_SHEET_PATH, 'modules/pm-homebrew-5e/assets/vfx/coin-heads-sheet.webp');
assert.equal(COIN_TAILS_SHEET_PATH, 'modules/pm-homebrew-5e/assets/vfx/coin-tails-sheet.webp');
assert.equal(DEFAULT_COIN_HEADS_SFX, 'modules/pm-homebrew-5e/assets/sfx/coin-heads.ogg');
assert.equal(DEFAULT_COIN_TAILS_SFX, 'modules/pm-homebrew-5e/assets/sfx/coin-tails.ogg');

assert.deepEqual([1, 2, 3, 4].map(bodBinaryBits), [[0,0], [0,1], [1,0], [1,1]]);
assert.throws(() => bodBinaryBits(0), RangeError);
assert.equal(getBodConfig().slashPauseMs, 820);

function vertices(clip) {
  assert.match(clip, /^polygon\([\d.% ,]+\)$/);
  return clip.slice(8, -1).split(', ');
}
const original = computeBodGeometry();
assert.equal(original.angleDeg, -30);
assert.deepEqual([original.coin1X, original.coin1Y, original.coin2X, original.coin2Y], [22.2872, 66, 77.7128, 34]);
assert.deepEqual(new Set(vertices(original.clipTop)), new Set(['0% 0%', '100% 0%', '100% 21.13%', '0% 78.87%']));
assert.deepEqual(new Set(vertices(original.clipBottom)), new Set(['0% 78.87%', '100% 21.13%', '100% 100%', '0% 100%']));
for (let slashAngleDeg = -90; slashAngleDeg <= 90; slashAngleDeg++) {
  const geo = computeBodGeometry({ slashAngleDeg });
  const rad = slashAngleDeg * Math.PI / 180;
  assert.ok(geo.splitX * Math.sin(rad) - geo.splitY * Math.cos(rad) > 0);
  for (const clip of [geo.clipTop, geo.clipBottom]) {
    const points = vertices(clip).map(pair => pair.split(' ').map(parseFloat));
    assert.ok(points.length >= 3);
    points.forEach(([px, py], index) => {
      assert.ok(px >= 0 && px <= 100 && py >= 0 && py <= 100);
      const [qx, qy] = points[(index + 1) % points.length];
      const [rx, ry] = points[(index + 2) % points.length];
      assert.ok((qx - px) * (ry - py) - (qy - py) * (rx - px) > 0, clip);
    });
  }
}
for (const [key, min, max] of [['slashAngleDeg', -90, 90], ['stageScale', 40, 200],
  ['iconScale', 40, 180], ['coinScale', 50, 180], ['slashThickness', 1, 16]]) {
  assert.equal(extractBodWorldConfig({ [key]: -999 })[key], min);
  assert.equal(extractBodWorldConfig({ [key]: 999 })[key], max);
}

const cfg = sanitizeBodConfig({ coin1LockMs: 9999, coin2LockMs: 0, sfxVolume: -1 });
assert.equal(cfg.coin2LockMs, 1680);
assert.equal(cfg.sfxVolume, 0);
assert.equal('sfxVolume' in extractBodWorldConfig(cfg), false);
for (const key of ['customCoinTossSfx', 'customCoinLandSfx', 'customCoinLandLitSfx', 'customSlashSfx']) {
  assert.equal(extractBodWorldConfig({ [key]: '  cue.ogg  ' })[key], 'cue.ogg');
}
assert.deepEqual(computeBodTimeline(4), {
  cut: true, coin1At: 650, coin2At: 1050, pauseMs: 820,
  slashStart: 1870, slashMs: 320, impactAt: 2004, totalDuration: 3340,
});
assert.equal(computeBodTimeline(4, {}, true).impactAt, 1012);
assert.equal(computeBodTimeline(3).totalDuration, 2200);
for (const total of [18, 19]) {
  const actor = { rollSavingThrow: async (...args) => {
    assert.deepEqual(args, [{ ability: 'con', target: 19, rolls: [{ options: { disadvantage: true } }] },
      { configure: false }, { create: true }]);
    return [{ total }];
  } };
  assert.equal(await save(actor, 'con', 19, { disadvantage: true }), total === 19);
}
assert.equal(await save({ rollAbilitySave: async () => ({ total: 19 }) }, 'con', 19), true);
assert.equal(await save({ rollSavingThrow: async () => null }, 'con', 19), false);

const user = { isGM: true, active: true, id: 'gm' };
const hooks = new Map();
const cards = [];
globalThis.game = { user, users: [user], modules: new Map([['midi-qol', { active: true }]]),
  pmHomebrew: { automations: new Map() } };
globalThis.Hooks = { on: (name, fn) => hooks.set(name, fn) };
globalThis.ChatMessage = { getSpeaker: () => ({}), create: card => cards.push(card) };
registerShi();
const flags = { shiRole: 'yujin', shiSquad: 'section-2' };
const legact = { max: 2, spent: 1 };
const yujin = {
  system: { resources: { legact } },
  getFlag: (_, key) => flags[key],
  setFlag: (_, key, value) => { flags[key] = value; },
  update: changes => {
    for (const [key, value] of Object.entries(changes)) legact[key.split('.').at(-1)] = value;
  },
};
const cast = () => rollBoundaryOfDeath(yujin, { forcedRoll: 1 });
await cast();
assert.deepEqual(legact, { max: 2, spent: 0 });
for (const event of ['pm5e.turnStart', 'dnd5e.restCompleted']) {
  await cast();
  assert.equal(legact.max, 3);
  const before = cards.length;
  await cast();
  assert.equal(cards.length, before + 1);
  await hooks.get(event)(yujin);
  assert.equal(legact.max, 2);
  assert.equal(flags.shiLegactBaseMax, null);
}

const hits = [], stuns = [];
const tokens = [18, 19].map(total => ({
  document: { uuid: 'Token.' + total },
  actor: {
    id: 'same-base-actor',
    rollSavingThrow: async () => [{ total }],
    toggleStatusEffect: async status => ({ update: ({ duration }) => stuns.push([total, status, duration.rounds]) }),
  },
}));
globalThis.MidiQOL = { applyTokenDamage: async (parts, amount, targets) => {
  assert.deepEqual(parts, [{ damage: 45, type: 'force' }]);
  assert.equal(amount, 45);
  hits.push(...targets);
} };
const result = await rollBoundaryOfDeath(yujin, { forcedRoll: 4, targets: [...tokens, tokens[0]] });
assert.deepEqual(hits, tokens);
assert.deepEqual(stuns, [[18, 'stunned', 1]]);
assert.deepEqual(result.targets, tokens.map(t => t.actor));
let update;
MidiQOL.applyTokenDamage = async () => { throw new Error('mock failure'); };
const warn = console.warn;
try {
  console.warn = message => assert.match(message, /falling back to hp/);
  await damage({ document: {}, actor: { system: { attributes: { hp: { value: 60, max: 80 } } },
    update: changes => { update = changes; } } }, 45);
} finally { console.warn = warn; }
assert.deepEqual(update, { 'system.attributes.hp.value': 15 });

const overlays = new Set();
globalThis.document = {
  body: { append: el => overlays.add(el) },
  createElement: () => ({
    style: { setProperty(key, value) { this[key] = value; } },
    children: [], setAttribute() {}, append(child) { this.children.push(child); }, remove() { overlays.delete(this); },
  }),
};
const first = playBoundaryOfDeathVfx(4);
const second = playBoundaryOfDeathVfx(2);
await first;
assert.equal(overlays.size, 1);
const [overlay] = overlays;
assert.equal(overlay.style['--pm-bod-coin1-anim-ms'], '766ms');
assert.equal(overlay.style['--pm-bod-coin2-delay-ms'], '417ms');
const halves = overlay.children[0].children;
assert.equal(halves.length, 2);
for (const half of halves) {
  const [, high, low] = half.children;
  assert.match(high.className, /pm5e-bod-coin--tails/);
  assert.match(low.className, /pm5e-bod-coin--heads/);
}
stopBoundaryOfDeathVfx();
await second;
assert.equal(overlays.size, 0);
console.log('PASS: bits, config, timeline, saves, legendary actions, token damage, stun, HP fallback, preview cancellation');

const timers = new Map();
const originalTimers = { setTimeout, clearTimeout };
let stopped = 0;
let started = 0;
const frequencies = [];
const param = { setValueAtTime(value) { if (value) frequencies.push(value); }, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} };
const audioNode = () => ({
  frequency: param, gain: param, Q: {}, connect() {}, disconnect() {},
  start() { started++; }, stop() {},
});
globalThis.AudioContext = class {
  currentTime = 0;
  sampleRate = 8000;
  createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
  createBufferSource = audioNode;
  createOscillator = audioNode;
  createGain = audioNode;
  createBiquadFilter = audioNode;
};
const timeline = computeBodTimeline(4);
const audioConfig = getBodConfig({ customSlashSfx: 'slash.ogg' });
const helper = {};
globalThis.foundry = { audio: { AudioHelper: helper } };
try {
  globalThis.setTimeout = (fn, ms) => { timers.set(ms, () => { timers.delete(ms); fn(); }); return ms; };
  globalThis.clearTimeout = ms => timers.delete(ms);
  helper.play = async () => { throw new Error('missing file'); };
  playBoundaryOfDeathSfx(4, timeline, audioConfig);
  timers.get(timeline.slashStart)();
  await Promise.resolve();
  timers.get(timeline.impactAt)();
  assert.equal(started, 6);
  let resolveSound;
  helper.play = () => new Promise(resolve => { resolveSound = resolve; });
  playBoundaryOfDeathSfx(4, timeline, audioConfig);
  timers.get(timeline.slashStart)();
  stopBoundaryOfDeathSfx();
  resolveSound({ stop() { stopped++; } });
  await Promise.resolve();
  assert.equal(stopped, 1);
  assert.equal(timers.size, 0);

  playBoundaryOfDeathSfx(4, timeline, audioConfig);
  timers.get(timeline.slashStart)();
  timers.get(timeline.impactAt)();
  assert.equal(started, 6);
  resolveSound(null);
  await Promise.resolve();
  assert.equal(started, 12);

  const played = [];
  helper.play = async ({ src }) => {
    played.push(src);
    return { stop() {} };
  };
  const pair = computeBodTimeline(2);
  for (const [roll, overrides, expected] of [
    [2, undefined, [DEFAULT_COIN_TAILS_SFX, DEFAULT_COIN_HEADS_SFX]],
    [3, undefined, [DEFAULT_COIN_HEADS_SFX, DEFAULT_COIN_TAILS_SFX]],
    [2, { customCoinLandLitSfx: 'lit.ogg' }, [DEFAULT_COIN_TAILS_SFX, 'lit.ogg']],
  ]) {
    played.length = 0;
    playBoundaryOfDeathSfx(roll, pair, getBodConfig(overrides));
    timers.get(pair.coin1At)();
    timers.get(pair.coin2At)();
    await Promise.resolve();
    assert.deepEqual(played, expected);
  }
  for (const lit of ['', 'lit.ogg']) {
    played.length = 0;
    playBoundaryOfDeathSfx(2, pair, getBodConfig({
      customCoinLandSfx: 'land.ogg', customCoinLandLitSfx: lit,
    }));
    timers.get(pair.coin1At)();
    await Promise.resolve();
    timers.get(pair.coin2At)();
    await Promise.resolve();
    assert.deepEqual(played, ['land.ogg', lit || 'land.ogg']);
    assert.equal(started, 12);
  }

  played.length = frequencies.length = 0;
  helper.play = async ({ src }) => {
    played.push(src);
    if (src === 'lit.ogg') throw new Error('missing landing');
    return { stop() {} };
  };
  const coins = getBodConfig({ customCoinTossSfx: 'toss.ogg', customCoinLandLitSfx: 'lit.ogg' });
  playBoundaryOfDeathSfx(4, timeline, coins);
  timers.get(0)();
  await Promise.resolve();
  assert.deepEqual(played, ['toss.ogg']);
  assert.deepEqual(frequencies, []);
  timers.get(timeline.coin1At)();
  await Promise.resolve();
  assert.deepEqual(frequencies, [1180, 1770, 2950]);
  frequencies.length = 0;
  timers.get(timeline.coin2At)();
  assert.deepEqual(frequencies, [58, 1800]);
  await Promise.resolve();
  assert.deepEqual(frequencies, [58, 1800, 1568, 2350, 4700]);
  assert.deepEqual(played, ['toss.ogg', 'lit.ogg', 'lit.ogg']);

  helper.play = () => new Promise(resolve => { resolveSound = resolve; });
  playBoundaryOfDeathSfx(4, timeline, coins);
  timers.get(timeline.coin1At)();
  stopBoundaryOfDeathSfx();
  resolveSound({ stop() { stopped++; } });
  await Promise.resolve();
  assert.equal(stopped, 2);
  frequencies.length = 0;
  helper.play = async () => { throw new Error('missing built-in coin audio'); };
  playBoundaryOfDeathSfx(2, pair, getBodConfig());
  timers.get(pair.coin1At)();
  timers.get(pair.coin2At)();
  await Promise.resolve();
  assert.deepEqual(frequencies, [310, 1320, 1980]);
  stopBoundaryOfDeathSfx();
  assert.equal(timers.size, 0);
  assert.equal(timers.size, 0);
} finally {
  Object.assign(globalThis, originalTimers);
}
console.log('PASS: coin audio selection, tension and chime fallback, procedural slash fallback, late custom audio cancellation, timer cleanup');

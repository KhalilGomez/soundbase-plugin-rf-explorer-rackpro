import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setBackend } from '../driver/backend.js';
import { CARRIERS, createFakeRfExplorer } from '../driver/fake-rfe.js';
import { planSweep } from '../driver/rfe-client.js';
import { parseConfigLine } from '../driver/protocol.js';
import { PRODUCT, createSpectrumAnalyzerAdapter, discoverDevices } from '../adapter.js';

const boards = [
  { minKhz: 240_000, maxKhz: 960_000, maxSpanKhz: 300_000, size: 224 },
  { minKhz: 240_000, maxKhz: 960_000, maxSpanKhz: 100_000, size: 112 },
];
const setup = async (options) => {
  const fake = createFakeRfExplorer(options);
  setBackend({ listPorts: async () => [{ path: 'p' }], openTransport: async () => fake.transport });
  const a = createSpectrumAnalyzerAdapter({ id: 'usb:p' });
  await a.open();
  return { fake, a };
};
const next = (a) => new Promise((ok, no) => {
  const t = setTimeout(() => no(new Error('no trace')), 8000);
  a.startSweep((x) => { clearTimeout(t); ok(x); });
});

test('plans always fit the board and cover the request', () => {
  for (const board of boards) for (let i = 0; i < 10000; i += 1) {
    const startHz = Math.random() * 1.1e9, stopHz = startHz + Math.random() * 9e8, pointCount = 1 + Math.random() * 6000;
    const p = planSweep({ startHz, stopHz, pointCount }, board);
    const why = JSON.stringify({ startHz, stopHz, pointCount, p: { ...p, segments: p.segments.length } });
    assert.ok(p.startKhz >= 240_000 && p.stopKhz <= 960_000, why);
    assert.ok(p.points >= board.size && p.points <= 4032, why);
    const want = Math.min(960_000, Math.max(stopHz / 1000, p.startKhz));
    assert.ok(p.stopKhz > want - p.stepKhz - 1, why);
    const seen = new Set();
    for (const s of p.segments) {
      assert.ok(s.stopKhz - s.startKhz <= board.maxSpanKhz && s.startKhz >= 240_000 && s.stopKhz <= 960_000, why);
      for (let k = 0; k < board.size; k += 1) seen.add(s.at + k);
    }
    assert.equal(seen.size, p.points, why);
  }
});

for (const [name, options] of [['normal', {}], ['112-point board', { points: 112, maxSpan: 100_000, offset: 0 }], ['no abort marker', { marker: false }], ['step = span/224', { divisor: 224 }]]) {
  test(`joined trace puts carriers where they are: ${name}`, async () => {
    const { fake, a } = await setup(options);
    const c = await a.applyConfig({ startHz: 470e6, stopHz: 608e6, pointCount: 1000 });
    const trace = await next(a);
    assert.equal(trace.length, c.pointCount);
    assert.ok(trace.every(Number.isFinite));
    const step = (c.stopHz - c.startHz) / (c.pointCount - 1);
    for (const k of CARRIERS) {
      const bin = Math.round((k.hz - c.startHz) / step);
      assert.equal(Math.max(...trace.slice(bin - 1, bin + 2)), k.dbm);
    }
    assert.ok(trace.filter((v) => v > -100).length <= 6);
    assert.equal(fake.state.unsupported, undefined);
    assert.equal(fake.state.rejected, undefined);
    await a.close();
    assert.deepEqual([fake.state.start, fake.state.calculator], [430_000, 4]);
    assert.equal(fake.state.levels, '-110,-120');
    assert.ok(Math.abs(fake.state.stop - 440_000) < 100);
  });
}

test('retuning mid-sweep yields only the new geometry', async () => {
  const { a } = await setup();
  await a.applyConfig({ pointCount: 1500 });
  const got = [];
  await a.startSweep((t) => got.push(t.length));
  await new Promise((r) => setTimeout(r, 30));
  const c = await a.applyConfig({ startHz: 510e6, stopHz: 530e6, pointCount: 112 });
  got.length = 0;
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(got.length > 2);
  assert.ok(got.every((n) => n === c.pointCount));
  await a.stopSweep();
  const n = got.length;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(got.length, n);
  await a.close();
});

test('unplugging is reported', async () => {
  const { fake, a } = await setup();
  let fatal;
  a.onFatal = (e) => { fatal = e; };
  await a.applyConfig({});
  await next(a);
  fake.unplug();
  assert.match(fatal.message, /no longer present/);
  await a.close();
});

test('discovery finds it, and the product is in the manifest', async () => {
  const fake = createFakeRfExplorer();
  setBackend({ listPorts: async () => [{ path: 'q' }], openTransport: async () => fake.transport });
  const [d] = await discoverDevices();
  assert.equal(d.product, PRODUCT);
  assert.deepEqual(fake.state.received, ['C0']);
  const manifest = JSON.parse(readFileSync(new URL('../soundbase-plugin.json', import.meta.url)));
  assert.equal(manifest.products[0].deviceTypeId, PRODUCT);
});

test('the configuration line of a real RackPRO is read', () => {
  const c = parseConfigLine('#C2-F:0544571,0004321,-110,-120,0224,0,000,0240000,0960000,0300000,00005,-100,000');
  assert.deepEqual([c.startHz, c.pointCount, c.maxSpanHz, c.topDbm, c.offsetDb, c.calculator], [544_571_000, 224, 300e6, -110, -100, 0]);
});

test('a port remembered from another computer falls back to the RackPRO here', async () => {
  const tried = [];
  const backend = (paths) => setBackend({
    listPorts: async () => paths.map((path) => ({ path })),
    openTransport: async ({ path }) => { tried.push(path); return createFakeRfExplorer({ silent: path === 'other' }).transport; },
  });
  for (const paths of [['/dev/tty.x'], ['other', '/dev/tty.x']]) {
    backend(paths);
    const a = createSpectrumAnalyzerAdapter({ id: 'usb:COM5' });
    await a.open();
    assert.equal(tried.at(-1), '/dev/tty.x');
    await a.close();
  }
  backend(['COM5', '/dev/tty.x']);
  const b = createSpectrumAnalyzerAdapter({ id: 'usb:COM5' });
  await b.open();
  assert.equal(tried.at(-1), 'COM5');
  await b.close();
  backend([]);
  await assert.rejects(createSpectrumAnalyzerAdapter({ id: 'usb:COM5' }).open(), /not on this computer/);
});

test('other RF Explorer models are left to their own plugins', async () => {
  for (const model of [10, 11]) {
    setBackend({ listPorts: async () => [{ path: `m${model}` }], openTransport: async () => createFakeRfExplorer({ model }).transport });
    assert.deepEqual(await discoverDevices(), []);
  }
});

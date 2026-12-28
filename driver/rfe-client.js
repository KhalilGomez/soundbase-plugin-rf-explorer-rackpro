// One classic RF Explorer (RackPRO) on one serial port.
//
// The board sweeps a fixed number of points (224 on a RackPRO with firmware
// 1.11E) over at most <Max_Span> (300 MHz there). To give
// SoundBase a wide, fine trace, the requested range is cut into segments; each
// is swept in turn and joined into one trace. Only C0, C2-F and C+ are sent.
import { CALCULATOR_NORMAL, commands, createParser, parseConfigLine, parseModelLine } from './protocol.js';

export const MAX_POINT_COUNT = 4032;
export const DEFAULT_POINT_COUNT = 672;
const MIN_STEP_KHZ = 2;
const REPLY_MS = 2000;
const SWEEP_MS = 15_000;
const ATTEMPTS = 3;
// measured on a RackPRO, firmware 1.11E: 0.22 s a segment above 85 kHz RBW,
// 0.28 s at 48 kHz
const MS_PER_POINT = 1.2;
const SEGMENT_OVERHEAD_MS = 10;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cancelled = () => Object.assign(new Error('cancelled'), { cancelled: true });

/** Pure: turn a request into a uniform whole-kHz grid and its segments. */
export function planSweep({ startHz, stopHz, pointCount }, { minKhz, maxKhz, maxSpanKhz, size }) {
  const n = size - 1;
  const maxStep = Math.max(MIN_STEP_KHZ, Math.floor(maxSpanKhz / n));
  const start = clamp(Math.round(startHz / 1000), minKhz, maxKhz - n * MIN_STEP_KHZ);
  const stop = clamp(Math.round(stopHz / 1000), start + n * MIN_STEP_KHZ, maxKhz);
  const wanted = clamp(Math.round(pointCount), size, MAX_POINT_COUNT);
  let step = clamp(Math.ceil((stop - start) / (wanted - 1)), MIN_STEP_KHZ, maxStep);
  // never fewer points than one segment, never past the top of the range
  if ((stop - start) / step < n && start + n * step > maxKhz) {
    step = Math.max(MIN_STEP_KHZ, Math.floor((stop - start) / n));
  }
  let points = Math.ceil((stop - start) / step) + 1;
  while (start + (points - 1) * step > maxKhz) points -= 1;
  points = Math.max(points, size);
  const segments = [];
  for (let first = 0; first < points; first += size) {
    // the last segment slides back so it stays full width inside the grid
    const at = Math.min(first, points - size);
    segments.push({ at, startKhz: start + at * step, stopKhz: start + (at + n) * step });
  }
  return { size, startKhz: start, stopKhz: start + (points - 1) * step, stepKhz: step, points, segments };
}

export class RfExplorerClient {
  constructor({ path, openTransport, replyTimeoutMs = REPLY_MS }) {
    Object.assign(this, { path, openTransport, replyTimeoutMs });
    this.transport = null;
    this.identity = null;
    this.config = null;
    this.initial = null;
    this.plan = null;
    this.tuned = null;
    this.onSweep = null;
    this.onFatal = null;
    this.closing = false;
    this.waiters = new Set();
    this.generation = 0;
    this.loop = Promise.resolve();
    this.queue = Promise.resolve();
    this.parser = createParser((m) => this._onMessage(m));
  }

  async identify() {
    this.transport = await this.openTransport({ path: this.path });
    this.transport.onData((chunk) => this.parser.push(chunk));
    this.transport.onClose((error) => this._onTransportClosed(error));
    for (let attempt = 1; ; attempt += 1) {
      const both = Promise.all([
        this._waitFor((m) => m.type === 'line' && parseModelLine(m.text)),
        this._waitFor((m) => m.type === 'line' && parseConfigLine(m.text)),
      ]);
      this.transport.write(commands.requestConfig());
      try {
        const [model] = await both;
        this.identity = { ...this.identity, ...model };
        break;
      } catch (error) {
        if (this.closing || !this.transport) throw error;
        if (attempt >= 2) {
          throw new Error(`No RF Explorer answered on ${this.path}. Check that it is on, set to 500 kbps, and that no other program is using it.`);
        }
      }
    }
    const { startHz, stepHz, pointCount, calculator, topDbm, bottomDbm } = this.config;
    this.initial = {
      startKhz: Math.round(startHz / 1000),
      stopKhz: Math.round((startHz + stepHz * (pointCount - 1)) / 1000),
      calculator,
      topDbm,
      bottomDbm,
    };
    return this.identity;
  }

  async prepare() {
    // the unit's own max-hold would make every sweep an accumulation
    if (this.config.calculator !== CALCULATOR_NORMAL) {
      this.transport.write(commands.setCalculator(CALCULATOR_NORMAL));
    }
  }

  get limits() {
    return { minFrequencyHz: this.config.minFrequencyHz, maxFrequencyHz: this.config.maxFrequencyHz };
  }

  configure(request) {
    const run = () => this._configure(request);
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  async _configure(request) {
    if (!this.transport || !this.config) throw new Error(`RF Explorer on ${this.path} is not open`);
    await this._halt();
    let plan;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      plan = planSweep(request, {
        minKhz: this.config.minFrequencyHz / 1000,
        maxKhz: this.config.maxFrequencyHz / 1000,
        maxSpanKhz: this.config.maxSpanHz / 1000,
        size: this.config.pointCount,
      });
      // tune the first segment now, so a unit that stopped answering fails here
      await this._tune(plan.segments[0]);
      // the unit may pick another point count for the new range: plan again
      if (this.config.pointCount === plan.size) break;
    }
    this.plan = plan;
    const rbwKhz = (this.config.rbwHz || plan.stepKhz * 1000) / 1000;
    const perSegment = this.config.pointCount * MS_PER_POINT * Math.max(1, plan.stepKhz / rbwKhz);
    this._run();
    return {
      startHz: plan.startKhz * 1000,
      stopHz: plan.stopKhz * 1000,
      pointCount: plan.points,
      rbwHz: this.config.rbwHz,
      sweepTimeMs: Math.round((perSegment + SEGMENT_OVERHEAD_MS) * plan.segments.length),
    };
  }

  startSweep(onSweep) {
    this.onSweep = onSweep;
    this._run();
  }

  stopSweep() {
    this.onSweep = null;
    this._cancel();
  }

  _run() {
    if (!this.onSweep || !this.plan || this.closing) return;
    this._cancel();
    const generation = this.generation;
    this.loop = this.loop.then(() => this._sweepLoop(generation));
  }

  _cancel() {
    this.generation += 1;
    for (const w of [...this.waiters]) if (w.sweeping) w.reject(cancelled());
  }

  async _halt() {
    this._cancel();
    await this.loop;
  }

  async _sweepLoop(generation) {
    const live = () => generation === this.generation && this.transport && !this.closing;
    let failures = 0;
    while (live()) {
      const { plan } = this;
      const trace = new Array(plan.points);
      try {
        for (const segment of plan.segments) {
          if (!live()) return;
          const samples = await this._sweepSegment(segment);
          const { startHz, stepHz } = this.config;
          for (let i = 0; i < plan.size; i += 1) {
            // <AmpOffset> is left out on purpose: a RackPRO reported -100 dB,
            // which would push the whole trace below any real level.
            // place by the spacing the unit reports, not the one asked for
            const hz = (segment.startKhz + i * plan.stepKhz) * 1000;
            const from = clamp(Math.round((hz - startHz) / stepHz), 0, samples.length - 1);
            trace[segment.at + i] = samples[from];
          }
        }
        failures = 0;
        if (live()) this.onSweep?.(trace);
      } catch (error) {
        if (!live() || error.cancelled) return;
        this.tuned = null;
        failures += 1;
        if (failures >= ATTEMPTS) {
          this.onFatal?.(new Error(`RF Explorer on ${this.path} stopped sending sweeps. Check that it is on and not in a menu.`));
          return;
        }
      }
    }
  }

  async _sweepSegment(segment) {
    // a range the unit already has gets no echo, so it is not sent again
    if (this.tuned !== `${segment.startKhz}-${segment.stopKhz}`) await this._tune(segment, true);
    const size = this.config.pointCount;
    const m = await this._waitFor((x) => x.type === 'sweep' && x.amplitudes.length === size && x, {
      timeoutMs: SWEEP_MS,
      sweeping: true,
    });
    return m.amplitudes;
  }

  /** Set the range and wait for its echo. Unchanged ranges get no echo, so ask. */
  async _tune({ startKhz, stopKhz }, sweeping = false) {
    this.tuned = null;
    const match = (m) => {
      const c = m.type === 'line' && parseConfigLine(m.text);
      if (!c || c.startHz !== startKhz * 1000) return null;
      const end = c.startHz + c.stepHz * (c.pointCount - 1);
      // some firmware may divide by the point count: allow two steps of slack
      return Math.abs(end - stopKhz * 1000) <= 2 * c.stepHz ? c : null;
    };
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      if (!this.transport) throw new Error('transport closed');
      const reply = this._waitFor(match, { sweeping });
      this.transport.write(attempt % 2 ? commands.requestConfig() : commands.setRange(startKhz, stopKhz));
      try {
        await reply;
        this.tuned = `${startKhz}-${stopKhz}`;
        return;
      } catch (error) {
        if (error.cancelled || this.closing || !this.transport) throw error;
      }
    }
    throw new Error(`RF Explorer on ${this.path} did not accept ${startKhz}-${stopKhz} kHz`);
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    this.onSweep = null;
    this.generation += 1;
    for (const w of [...this.waiters]) w.reject(cancelled());
    const { transport, initial } = this;
    this.transport = null;
    if (!transport) return;
    try {
      if (initial) {
        transport.write(commands.setRange(initial.startKhz, initial.stopKhz, initial.topDbm, initial.bottomDbm));
        if (initial.calculator != null) transport.write(commands.setCalculator(initial.calculator));
      }
    } catch { /* already gone */ }
    try { await transport.close(); } catch { /* already gone */ }
  }

  _waitFor(match, { timeoutMs = this.replyTimeoutMs, sweeping = false } = {}) {
    return new Promise((resolve, reject) => {
      const done = (fn) => (value) => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
        fn(value);
      };
      const waiter = { match, sweeping, resolve: done(resolve), reject: done(reject) };
      const timer = setTimeout(() => waiter.reject(new Error('timed out')), timeoutMs);
      this.waiters.add(waiter);
    });
  }

  _onMessage(message) {
    let m = message;
    if (m.type === 'line') {
      // a sweep cut short without a marker can leave bytes before the reply
      const at = m.text.search(/#(C2-[FfM]:|Sn)/);
      if (at > 0) m = { ...m, text: m.text.slice(at) };
      const config = parseConfigLine(m.text);
      if (config) this.config = config;
      const serial = /^#Sn(\w+)/.exec(m.text);
      if (serial) this.identity = { ...this.identity, serialNumber: serial[1] };
    }
    for (const w of [...this.waiters]) {
      const value = w.match(m);
      if (value) w.resolve(value);
    }
  }

  _onTransportClosed(error) {
    if (this.closing) return;
    this.transport = null;
    this.generation += 1;
    for (const w of [...this.waiters]) w.reject(new Error('transport closed'));
    this.onFatal?.(new Error(`Serial port ${this.path} is no longer present${error?.message ? ` (${error.message})` : ''}`));
  }
}

/** Ask what is on a port, change nothing, release it. */
export async function probeIdentity({ path, openTransport }) {
  const client = new RfExplorerClient({ path, openTransport, replyTimeoutMs: 1000 });
  try {
    return { ...(await client.identify()), config: client.config };
  } finally {
    client.initial = null;
    await client.close();
  }
}

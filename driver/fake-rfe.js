// A simulated RackPRO. Its limits (224 points, 300 MHz span, -100 dB offset) are
// those a real unit on firmware 1.11E reported; its sweeps are invented.
export const CARRIERS = [{ hz: 518_100_000, dbm: -45 }, { hz: 598_400_000, dbm: -60 }];
const pad = (v, n) => String(Math.round(v)).padStart(n, '0');
export function createFakeRfExplorer({ msPerPoint = 0.02, silent = false, model = 3, marker = true, points: P = 224, maxSpan = 300_000, offset = -100, divisor = P - 1 } = {}) {
  const state = { start: 430_000, stop: 440_000, calculator: 4, levels: '-110,-120', received: [] };
  let onData, onClose, timer, open = true, running = false;
  const emit = (b) => { if (open && !silent) setImmediate(() => open && onData?.(b)); };
  const line = (t) => emit(Buffer.from(`${t}\r\n`, 'latin1'));
  const step = () => Math.floor(((state.stop - state.start) * 1000) / divisor);
  const config = () => `#C2-F:${pad(state.start, 7)},${pad(step(), 7)},${state.levels},${pad(P, 4)},0,000,0240000,0960000,${pad(maxSpan, 7)},${pad(Math.max(3, (step() * 1.2) / 1000), 5)},${offset < 0 ? '-' : '0'}${pad(Math.abs(offset), 3)},${pad(state.calculator, 3)}`;
  const frame = () => {
    const d = Buffer.alloc(P, 210);
    for (const c of CARRIERS) {
      const i = Math.round((c.hz - state.start * 1000) / step());
      if (i >= 0 && i < P) d[i] = -2 * c.dbm;
    }
    return Buffer.concat([Buffer.from([0x24, 0x53, P]), d, Buffer.from('\r\n')]);
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { emit(frame()); schedule(); }, Math.max(2, P * msPerPoint)); timer.unref?.(); };
  const cut = () => { if (running) emit(Buffer.concat([frame().subarray(0, 60), marker ? Buffer.from([0xff, 0xfe, 0xff, 0xfe, 0]) : Buffer.alloc(0)])); };
  const transport = {
    write(b) {
      const body = b.subarray(2).toString('latin1');
      state.received.push(body);
      if (body === 'C0') { cut(); line('#SnFAKE000000000001'); line(`#C2-M:${pad(model, 3)},255,1.11E`); line(config()); running = true; schedule(); }
      else if (body.startsWith('C2-F:')) {
        const [a, z] = body.slice(5).split(',').map(Number);
        if (a === state.start && z === state.stop) return;
        if (z - a > maxSpan || a < 240_000 || z > 960_000) { state.rejected = [a, z]; return; }
        cut(); state.start = a; state.stop = z; state.levels = body.slice(21); line(config()); running = true; schedule();
      } else if (body.startsWith('C+')) state.calculator = b[4];
      else state.unsupported = body;
    },
    onData(f) { onData = f; }, onClose(f) { onClose = f; },
    async close() { open = false; clearTimeout(timer); },
  };
  return { transport, state, unplug() { open = false; clearTimeout(timer); onClose?.(new Error('unplugged')); } };
}

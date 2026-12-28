// SoundBase adapter for the RF Explorer RackPRO.
import { USB_ID_PREFIX, createDiscovery } from './discovery.js';
import { getBackend } from './driver/backend.js';
import { MODEL_NAMES } from './driver/protocol.js';
import { DEFAULT_POINT_COUNT, MAX_POINT_COUNT, RfExplorerClient, probeIdentity } from './driver/rfe-client.js';

export const PRODUCT = 'plugin:rf-explorer-rackpro/rackpro';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const openPaths = new Set();
const openTransport = (options) => getBackend().openTransport(options);

function serialPathOf(device) {
  if (device?.config?.serialPath) return device.config.serialPath;
  if (String(device?.id).startsWith(USB_ID_PREFIX)) return device.id.slice(USB_ID_PREFIX.length);
  throw new Error(`device ${device?.id} has no serial port: set "Serial port" in its configuration`);
}

// A project saved on Windows names COM5; the same unit on a Mac is /dev/tty.…
// When the remembered port is not on this computer, use the RackPRO that is.
// A port typed by hand is respected as typed.
async function findPort(device) {
  const wanted = serialPathOf(device);
  if (device?.config?.serialPath) return wanted;
  const ports = (await getBackend().listPorts().catch(() => [])).map((p) => p.path);
  if (ports.includes(wanted)) return wanted;
  const free = ports.filter((path) => !openPaths.has(path));
  if (free.length === 1) return free[0];
  for (const path of free) {
    const id = await probeIdentity({ path, openTransport }).catch(() => null);
    if (id && MODEL_NAMES[id.mainModel]) return path;
  }
  throw new Error(`${wanted} is not on this computer and no free RackPRO was found. Check the USB cable, and that no other program or zone is using it.`);
}

class RackProAdapter {
  constructor(device) {
    this.device = device;
    this.client = null;
    this.effective = null;
    this.onFatal = null;
  }

  async open() {
    this.path = await findPort(this.device);
    openPaths.add(this.path);
    this.client = new RfExplorerClient({ path: this.path, openTransport });
    this.client.onFatal = (error) => this.onFatal?.(error);
    try {
      const identity = await this.client.identify();
      const model = MODEL_NAMES[identity.mainModel];
      if (!model) throw new Error(`${this.path} is an RF Explorer model ${identity.mainModel}, which this plugin does not drive`);
      await this.client.prepare();
      return {
        capabilities: { ...this.client.limits, minPointCount: this.client.config.pointCount, maxPointCount: MAX_POINT_COUNT },
        identity: { manufacturer: 'RF Venue', model, firmware: identity.firmware, serialNumber: identity.serialNumber ?? null },
      };
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async applyConfig(cfg = {}) {
    const prev = this.effective ?? { startHz: 470_000_000, stopHz: 608_000_000, pointCount: DEFAULT_POINT_COUNT };
    const startHz = isNum(cfg.startHz) ? cfg.startHz : prev.startHz;
    const stopHz = isNum(cfg.stopHz) ? cfg.stopHz : prev.stopHz;
    let { pointCount } = prev;
    if (isNum(cfg.pointCount)) pointCount = cfg.pointCount;
    else if (isNum(cfg.stepHz) && cfg.stepHz > 0) pointCount = Math.round(Math.max(0, stopHz - startHz) / cfg.stepHz) + 1;
    const { rbwHz, sweepTimeMs, ...settled } = await this.client.configure({ startHz, stopHz, pointCount });
    this.effective = settled;
    return { ...settled, resolved: { rbwHz, sweepTimeMs } };
  }

  async startSweep(onTrace) { this.client.startSweep(onTrace); }
  async stopSweep() { this.client?.stopSweep(); }

  async close() {
    const { client, path } = this;
    this.client = null;
    this.effective = null;
    try { await client?.close(); } finally { openPaths.delete(path); }
  }
}

export const createSpectrumAnalyzerAdapter = (device) => new RackProAdapter(device);

const discover = createDiscovery({
  productFor: (code) => (MODEL_NAMES[code] ? PRODUCT : null),
  listPorts: () => getBackend().listPorts(),
  probe: ({ path }) => probeIdentity({ path, openTransport }),
  isOpen: (path) => openPaths.has(path),
});
export const discoverDevices = () => discover();

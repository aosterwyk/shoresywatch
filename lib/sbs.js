import net from 'node:net';

const FORGET_MS = 60_000;
/** A socket silent this long may be dead (a Pi that lost power), so it is reopened. */
const SILENT_MS = 120_000;

/** "host", "host:port" or an empty string, for the BaseStation feed. */
export function sbsAddress(text) {
  const [, host, port] = /^(?:tcp:\/\/)?([^:/\s]*)(?::(\d+))?\/?$/.exec(text.trim()) ?? [];
  if (host === undefined) throw new Error(`config.json: "fr24Address" should look like 192.168.1.50:30003, not "${text}".`);
  return { host: host || 'localhost', port: Number(port ?? 30003) };
}

/**
 * Reads the BaseStation (SBS) text feed that the FR24 feeder's decoder serves on
 * port 30003. Each line carries only part of an aircraft's state, so lines are
 * merged here. Has the same poll() and location shape as Feeder.
 */
export class SbsFeed {
  constructor(address) {
    this.address = sbsAddress(address);
    this.location = null; // The feed does not say where the receiver is.
    this.aircraft = new Map();
    this.socket = null;
    this.connecting = null;
  }

  async poll(now = Date.now()) {
    await this.#connect();
    const list = [];
    for (const [hex, { seen, positionSeen, ...state }] of this.aircraft) {
      if (now - seen > FORGET_MS) this.aircraft.delete(hex);
      else list.push({ hex, ...state, seen_pos: positionSeen ? Math.max(0, now - positionSeen) / 1000 : undefined });
    }
    return list;
  }

  close() {
    this.socket?.destroy();
    this.socket = null;
  }

  #connect() {
    if (this.socket) return this.connecting;
    const { host, port } = this.address;
    const socket = net.connect({ host, port });
    let buffer = '';
    this.socket = socket;
    this.connecting = new Promise((resolve, reject) => {
      const timer = setTimeout(() => socket.destroy(new Error('timed out')), 4000);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.setTimeout(SILENT_MS, () => socket.destroy());
        console.log(`Reading aircraft from ${host}:${port}`);
        resolve();
      });
      socket.on('error', (err) => reject(new Error(`No FR24 data at ${host}:${port} (${err.code ?? err.message})`)));
      socket.on('close', () => {
        clearTimeout(timer);
        if (this.socket === socket) this.socket = null;
        reject(new Error(`No FR24 data at ${host}:${port} (connection closed)`));
      });
    });
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop().slice(-500);
      for (const line of lines) this.read(line);
    });
    return this.connecting;
  }

  /** Merges one line: MSG,type,,,hex,...,callsign,alt,speed,track,lat,lon,rate,...,onGround */
  read(line, now = Date.now()) {
    const field = line.trim().split(',');
    const hex = field[4]?.toLowerCase();
    if (field[0] !== 'MSG' || !/^[0-9a-f]{6}$/.test(hex) || hex === '000000') return;
    const state = this.aircraft.get(hex) ?? {};
    const number = (i) => (field[i]?.trim() ? Number.parseFloat(field[i]) : Number.NaN);
    const set = (key, i) => {
      const value = number(i);
      if (Number.isFinite(value)) state[key] = value;
    };
    if (field[10]?.trim()) state.flight = field[10].trim();
    if (field[21] === '-1') state.alt_baro = 'ground';
    else {
      if (field[21] === '0' && state.alt_baro === 'ground') delete state.alt_baro;
      set('alt_baro', 11);
    }
    set('gs', 12);
    set('track', 13);
    set('baro_rate', 16);
    if (Number.isFinite(number(14)) && Number.isFinite(number(15))) {
      state.lat = number(14);
      state.lon = number(15);
      state.positionSeen = now;
    }
    state.seen = now;
    this.aircraft.set(hex, state);
  }
}

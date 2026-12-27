import fs from 'node:fs/promises';

/** Where common feeder installs publish aircraft.json, tried in order when no address is set. */
const CANDIDATES = [
  'http://localhost:8080/data/',
  'http://localhost:8000/data/',
  'http://localhost:1090/data/',
  'http://localhost/tar1090/data/',
  'http://localhost/data/',
  'http://localhost:8080/tar1090/data/',
  'http://localhost/skyaware/data/',
  '/run/readsb/',
  '/run/adsb-feeder-ultrafeeder/readsb/',
  '/run/dump1090-fa/',
  'http://adsb-feeder.local:8080/data/',
  'http://adsb-feeder.local:8000/data/',
  'http://ultrafeeder/data/',
];

/** Accepts the address as people paste it: with or without /data/ or aircraft.json. */
export function feederBases(address) {
  const trimmed = address.trim();
  if (!trimmed) return CANDIDATES;
  if (trimmed.startsWith('/')) return [trimmed.replace(/(aircraft\.json)?$/, '').replace(/\/*$/, '/')];
  const url = new URL(/^https?:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`);
  const path = url.pathname.replace(/aircraft\.json$/, '').replace(/\/*$/, '/');
  const base = url.origin + path;
  return path.endsWith('/data/') ? [base] : [`${base}data/`, `${base}tar1090/data/`, base];
}

async function readJson(base, name) {
  if (base.startsWith('/')) return JSON.parse(await fs.readFile(base + name, 'utf8'));
  const response = await fetch(base + name, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
  if (!response.ok) throw new Error(`${base}${name} answered ${response.status}`);
  return response.json();
}

export class Feeder {
  constructor(address) {
    this.bases = feederBases(address);
    this.base = null;
    this.location = null;
    this.lastNow = null;
    this.lastChange = 0;
  }

  /** Returns the current aircraft list, or throws if no feeder answers or its data has stopped moving. */
  async poll() {
    const data = await this.#fetch();
    if (data.now !== this.lastNow) {
      this.lastNow = data.now;
      this.lastChange = Date.now();
    } else if (Date.now() - this.lastChange > 30_000) {
      throw new Error(`${this.base} is answering, but its data has not changed for 30 seconds`);
    }
    if (!this.location) await this.#locate();
    return data.aircraft;
  }

  async #fetch() {
    const failures = [];
    for (const base of this.base ? [this.base] : this.bases) {
      try {
        const data = await readJson(base, 'aircraft.json');
        if (!Array.isArray(data?.aircraft)) throw new Error(`${base}aircraft.json has no aircraft list`);
        if (!this.base) console.log(`Reading aircraft from ${base}`);
        this.base = base;
        return data;
      } catch (err) {
        failures.push(`${base} (${err.cause?.code ?? err.message})`);
      }
    }
    throw new Error(`No feeder answered: ${failures.join('; ')}`);
  }

  async #locate() {
    try {
      const { lat, lon } = await readJson(this.base, 'receiver.json');
      if (Number.isFinite(lat) && Number.isFinite(lon)) this.location = { lat, lon };
    } catch {
      // Some feeders do not publish a location; config.json can supply it.
    }
  }
}

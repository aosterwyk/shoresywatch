import fs from 'node:fs';
import zlib from 'node:zlib';

const NEWLINE = 10;

/**
 * A lookup over "key<TAB>value" lines sorted by key. The text stays in one
 * Buffer and is binary-searched, so 650,000 aircraft cost tens of megabytes
 * rather than the hundreds a Map would need on a Raspberry Pi.
 */
export class SortedFile {
  constructor(buffer) {
    this.buffer = buffer;
  }

  static load(url) {
    return new SortedFile(zlib.gunzipSync(fs.readFileSync(url)));
  }

  get(key) {
    const wanted = Buffer.from(`${key}\t`);
    const { buffer } = this;
    let low = 0;
    let high = buffer.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const start = middle === 0 ? 0 : buffer.lastIndexOf(NEWLINE, middle - 1) + 1;
      const newline = buffer.indexOf(NEWLINE, middle);
      const end = newline === -1 ? buffer.length : newline;
      const order = buffer.compare(wanted, 0, wanted.length, start, Math.min(start + wanted.length, end));
      if (order === 0) return buffer.toString('utf8', start + wanted.length, end);
      if (order < 0) low = end + 1;
      else high = start;
    }
    return null;
  }
}

export function loadReference(root) {
  const json = (name) => JSON.parse(fs.readFileSync(new URL(`data/${name}.json`, root), 'utf8'));
  const aircraft = SortedFile.load(new URL('data/aircraft.tsv.gz', root));
  const routes = SortedFile.load(new URL('data/routes.tsv.gz', root));
  const airports = json('airports');
  const airlines = json('airlines');
  const types = json('types');
  return {
    aircraft(hex) {
      const row = aircraft.get(hex.toUpperCase());
      if (!row) return {};
      const [registration, type, description, owner] = row.split('\t');
      return { registration, type, description, owner };
    },
    /** The airports a callsign is known to serve, in order, or null. */
    route(callsign) {
      const row = routes.get(callsign);
      if (!row) return null;
      const stops = row.split('-').map((code) => airports[code]);
      return stops.length > 1 && stops.every(Boolean) ? stops : null;
    },
    airline: (code) => airlines[code] ?? null,
    typeName: (code) => types[code] ?? null,
  };
}

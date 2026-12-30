import fs from 'node:fs';
import zlib from 'node:zlib';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const FILE = 'data/local-map.json.gz';
/** Change this when the query or the saved shape changes, so old files are fetched again. */
const FORMAT = 2;
const MILES_PER_DEGREE = 69.05;
const MAX_REACH_MILES = 120;
const MIN_WATER_DEGREES = 0.003;
const MIN_STEP_DEGREES = 0.0005;
const FIRST_RETRY_MS = 60_000;
const LAST_RETRY_MS = 6 * 3_600_000;

/** What a saved map was made for. Home is rounded, so only that much of it is sent out. */
export function mapKey({ home, mapRadiusMiles }) {
  return {
    format: FORMAT,
    lat: home.lat.toFixed(2),
    lon: home.lon.toFixed(2),
    // Well past the edge of a wide screen.
    reach: Math.ceil(Math.min(MAX_REACH_MILES, mapRadiusMiles * 3)),
  };
}

export function query({ lat, lon, reach }) {
  const latSpan = reach / MILES_PER_DEGREE;
  const lonSpan = latSpan / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const box = [+lat - latSpan, +lon - lonSpan, +lat + latSpan, +lon + lonSpan].map((v) => v.toFixed(3)).join(',');
  return `[out:json][timeout:90][maxsize:134217728][bbox:${box}];
(
  way["natural"~"^(water|wood)$"];
  relation["natural"~"^(water|wood)$"];
  way["landuse"~"^(forest|grass|meadow|cemetery|residential|commercial|industrial|retail)$"];
  relation["landuse"="forest"];
  way["leisure"~"^(park|golf_course)$"];
  relation["leisure"="park"];
  way["natural"="coastline"];
  way["waterway"="river"];
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"];
  way["aeroway"~"^(aerodrome|apron|runway|taxiway)$"];
  relation["aeroway"="aerodrome"];
  node["place"~"^(city|town|village)$"];
);
out geom;`;
}

const round = (value) => Math.round(value * 1e5) / 1e5;

/** [lat, lon] pairs with points too close to tell apart left out. */
function thin(geometry = []) {
  const points = [];
  geometry.forEach((point, i) => {
    if (!point) return;
    const [lat, lon] = [round(point.lat), round(point.lon)];
    const last = points.at(-1);
    const near = last && Math.abs(last[0] - lat) < MIN_STEP_DEGREES && Math.abs(last[1] - lon) < MIN_STEP_DEGREES;
    if (!near || i === geometry.length - 1) points.push([lat, lon]);
  });
  return points;
}

const same = (a, b) => a[0] === b[0] && a[1] === b[1];

/** Joins the pieces of a large lake's shore end to end into rings. */
export function stitch(pieces) {
  const left = pieces.filter((p) => p.length > 1);
  const rings = [];
  while (left.length) {
    let ring = left.pop();
    for (let i = 0; i < left.length && !same(ring[0], ring.at(-1)); i++) {
      const piece = left[i];
      const end = ring.at(-1);
      if (!same(piece[0], end) && !same(piece.at(-1), end)) continue;
      ring = ring.concat((same(piece[0], end) ? piece : piece.toReversed()).slice(1));
      left.splice(i, 1);
      i = -1;
    }
    rings.push(ring);
  }
  return rings;
}

const bigEnough = (ring) => [0, 1].some((axis) => {
  const values = ring.map((point) => point[axis]);
  return values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b)) >= MIN_WATER_DEGREES;
});

/** Which filled layer an outline belongs to. */
function areaLayer({ natural, landuse, aeroway }) {
  if (aeroway) return aeroway === 'apron' ? 'aprons' : 'airfields';
  if (natural === 'water') return 'water';
  return ['residential', 'commercial', 'industrial', 'retail'].includes(landuse) ? 'urban' : 'green';
}

const PEOPLE = { city: 50_000, town: 5000, village: 500 };

/** The layers of the map, from an Overpass answer. */
export function parse(elements) {
  const map = { urban: [], green: [], water: [], airfields: [], aprons: [], coast: [], rivers: [], roads: [], taxiways: [], runways: [], places: [] };
  for (const { type, tags = {}, geometry, members, lat, lon } of elements) {
    if (type === 'node') {
      if (tags.name) map.places.push({ name: tags['name:en'] ?? tags.name, at: [lat, lon], people: Number(tags.population) || (PEOPLE[tags.place] ?? 0) });
    } else if (type === 'relation') {
      // Outer shores and islands together; the even-odd fill rule leaves the islands dry.
      const rings = ['outer', 'inner'].flatMap((role) =>
        stitch(members.filter((m) => m.type === 'way' && m.role === role).map((m) => thin(m.geometry))));
      const kept = rings.filter((ring) => ring.length > 2 && bigEnough(ring));
      if (kept.length) map[areaLayer(tags)].push(kept);
    } else {
      const points = thin(geometry);
      if (points.length < 2) continue;
      if (tags.aeroway === 'runway') map.runways.push(points);
      else if (tags.aeroway === 'taxiway') map.taxiways.push(points);
      else if (tags.highway) map.roads.push({ kind: tags.highway, points });
      else if (tags.natural === 'coastline') map.coast.push(points);
      else if (tags.waterway === 'river') map.rivers.push(points);
      else if (points.length > 2 && bigEnough(points)) map[areaLayer(tags)].push([points]);
    }
  }
  map.places.sort((a, b) => b.people - a.people);
  return map;
}

/**
 * The detailed map around home: downloaded once from OpenStreetMap, saved
 * beside the other data (but never committed), and fetched again only when
 * home or the radius changes.
 */
export class LocalMap {
  layers = null;
  /** Goes up when there is something new to draw. */
  version = 0;

  constructor(root, config, { url = OVERPASS, log = console.log } = {}) {
    this.file = new URL(FILE, root);
    this.wanted = config.mapDetail && config.home.lat !== null ? mapKey(config) : null;
    this.url = url;
    this.log = log;
    this.retry = FIRST_RETRY_MS;
  }

  /** Never throws: without the download the app shows its plain map and tries again later. */
  async load() {
    if (!this.wanted) return;
    try {
      const saved = JSON.parse(zlib.gunzipSync(fs.readFileSync(this.file)));
      if (JSON.stringify(saved.key) === JSON.stringify(this.wanted)) return this.#use(saved.layers);
    } catch {
      // Missing or damaged, so fetch it.
    }
    try {
      this.log('Downloading the map around home from OpenStreetMap...');
      const layers = await this.#download();
      this.#use(layers);
      this.#save(layers);
      this.log('Map downloaded.');
    } catch (err) {
      this.log(`Could not download the map, trying again later: ${err.cause?.code ?? err.message}`);
      setTimeout(() => this.load(), this.retry).unref();
      this.retry = Math.min(LAST_RETRY_MS, this.retry * 2);
    }
  }

  async #download() {
    const response = await fetch(this.url, {
      method: 'POST',
      // The server asks each app to say what it is.
      headers: { 'User-Agent': 'ShoresyWatch/1.0' },
      body: new URLSearchParams({ data: query(this.wanted) }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    const data = await response.json();
    // A query that runs out of time or memory still answers 200, with only part of the map.
    if (data.remark || !Array.isArray(data.elements)) throw new Error(data.remark ?? 'the answer had no map in it');
    return parse(data.elements);
  }

  #use(layers) {
    this.layers = layers;
    this.version++;
  }

  #save(layers) {
    try {
      const next = new URL(`${this.file.href}.tmp`);
      fs.writeFileSync(next, zlib.gzipSync(JSON.stringify({ key: this.wanted, layers })));
      fs.renameSync(next, this.file);
    } catch (err) {
      this.log(`Could not save the map: ${err.message}`);
    }
  }
}

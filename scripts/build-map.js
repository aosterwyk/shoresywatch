// Rebuilds data/map.json.gz (coastlines, lake shores, state and province borders)
// from Natural Earth, which is public domain.
//   node scripts/build-map.js                 downloads about 36 MB
//   node scripts/build-map.js <folder>        uses .geojson files already downloaded
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const LAYERS = [['coast', 'ne_10m_coastline'], ['coast', 'ne_10m_lakes'], ['border', 'ne_10m_admin_1_states_provinces_lines']];
const folder = process.argv[2];

async function read(name) {
  if (folder) return JSON.parse(fs.readFileSync(path.join(folder, `${name}.geojson`), 'utf8'));
  console.log(`Downloading ${BASE}${name}.geojson`);
  const response = await fetch(`${BASE}${name}.geojson`);
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json();
}

/** The lines of any GeoJSON geometry, as arrays of [lon, lat]. */
function lines({ type, coordinates }) {
  if (type === 'LineString') return [coordinates];
  if (type === 'MultiLineString' || type === 'Polygon') return coordinates;
  if (type === 'MultiPolygon') return coordinates.flat();
  return [];
}

const out = [];
for (const [kind, name] of LAYERS) {
  for (const feature of (await read(name)).features) {
    if (!feature.geometry) continue;
    for (const line of lines(feature.geometry)) out.push([kind, line.flatMap((point) => point.slice(0, 2).map((v) => Math.round(v * 1000) / 1000))]);
  }
}
fs.writeFileSync(new URL('../data/map.json.gz', import.meta.url), zlib.gzipSync(JSON.stringify(out), { level: 9 }));
console.log(`map: ${out.length} lines`);

import fs from 'node:fs';
import zlib from 'node:zlib';
import { bearing, miles } from './geo.js';

const MILES_PER_DEGREE = 69.05;

/** Where a point is from home, in miles east and north. */
function offset(home, point) {
  const distance = miles(home, point);
  const angle = (bearing(home, point) * Math.PI) / 180;
  return [Math.round(distance * Math.sin(angle) * 100) / 100, Math.round(distance * Math.cos(angle) * 100) / 100];
}

/**
 * The background of the radar map around home: coast and border lines, and
 * airports. Everything is relative to home, so home's position is never sent out.
 */
export function mapAround(home, radiusMiles, root, detail = null) {
  // Wider than the radius, to fill the corners of a wide screen.
  const reach = radiusMiles * 2.5;
  const latSpan = reach / MILES_PER_DEGREE;
  const lonSpan = latSpan / Math.max(0.1, Math.cos((home.lat * Math.PI) / 180));
  const near = (lon, lat) => Math.abs(lat - home.lat) <= latSpan && Math.abs(((lon - home.lon + 540) % 360) - 180) <= lonSpan;

  const all = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('data/map.json.gz', root))));
  const lines = [];
  for (const [kind, flat] of all) {
    // The downloaded map draws shores far more exactly.
    if (detail && kind === 'coast') continue;
    let run = [];
    const finish = () => {
      if (run.length > 1) lines.push({ kind, points: run });
      run = [];
    };
    // Keep the points in reach, plus one either side so lines run off the edge.
    for (let i = 0; i < flat.length; i += 2) {
      const [lon, lat] = [flat[i], flat[i + 1]];
      const keep = near(lon, lat) || (i > 0 && near(flat[i - 2], flat[i - 1])) || (i + 2 < flat.length && near(flat[i + 2], flat[i + 3]));
      if (keep) run.push(offset(home, { lat, lon }));
      else finish();
    }
    finish();
  }

  const airports = Object.values(JSON.parse(fs.readFileSync(new URL('data/airports.json', root), 'utf8')))
    .filter((a) => /^[A-Z]{3}$/.test(a.code) && near(a.lon, a.lat))
    .map((a) => ({ code: a.code, at: offset(home, a) }));
  return { lines, airports, ...(detail && relative(home, detail)) };
}

/** The downloaded layers, moved from latitude and longitude to miles from home. */
function relative(home, { coast, rivers, roads, taxiways, runways, places, ...areas }) {
  const point = ([lat, lon]) => offset(home, { lat, lon });
  const line = (points) => points.map(point);
  return {
    ...Object.fromEntries(Object.entries(areas).map(([name, shapes]) => [name, shapes.map((rings) => rings.map(line))])),
    coast: coast.map(line),
    rivers: rivers.map(line),
    roads: roads.map(({ kind, points }) => ({ kind, points: line(points) })),
    taxiways: taxiways.map(line),
    runways: runways.map(line),
    places: places.map(({ name, at }) => ({ name, at: point(at) })),
  };
}

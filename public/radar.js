import { drawLabel } from './label.js';
import { describe } from './format.js';

const DISTANCE = { mi: 1, km: 1.609344, nm: 0.868976 };
const TRAIL_POINTS = 60;
const PLANE = [[0, -9], [2, -3], [9, 2], [9, 4], [2, 2], [1.5, 6], [4, 8], [4, 9], [0, 8], [-4, 9], [-4, 8], [-1.5, 6], [-2, 2], [-9, 4], [-9, 2], [-2, -3]];

/** Miles east and north of home, from the distance and bearing each flight carries. */
export function position({ distance, bearing }) {
  const angle = (bearing * Math.PI) / 180;
  return [distance * Math.sin(angle), distance * Math.cos(angle)];
}

/** The downloaded map is drawn like a standard street map; the plain one stays dark. */
const LIGHT = {
  land: '#f2efe9', halo: '#ffffff', ring: 'rgba(60, 60, 90, 0.35)', faint: '#55586a', place: '#333333', airport: '#4b3f8f',
  border: '#a36ba0', plane: '#16213e', chosen: '#d0021b', detail: '#3c4257', trail: 'rgba(22, 33, 62, 0.6)',
};
const DARK = {
  land: '#000000', halo: null, ring: '#262a3a', faint: '#6d7290', place: '#7b8094', airport: '#8a8fa8',
  border: '#33364a', plane: '#ffb347', chosen: '#ffffff', detail: '#a2a7b8', trail: '#8a6030',
};
/** Darker stand-ins for the title's grey lettering, orange dog and Brody Day ball. */
const LABEL_ON_LIGHT = { '#6d7290': LIGHT.plane, '#ffb347': '#c25e00', '#c8e63c': '#5f7d00' };
const palette = (background) => (background.water ? LIGHT : DARK);
const AREAS = [['urban', '#e0dfdf'], ['green', '#c8e3ac'], ['water', '#aad3df'], ['airfields', '#e4e0ee'], ['aprons', '#d4d4e2']];
/** Least important first, so bigger roads lie on top: [kind, color, edge, width]. */
const ROADS = [
  ['tertiary', '#ffffff', '#c4beb6', 1.2], ['secondary', '#f7fabf', '#b5b877', 1.6], ['primary', '#fcd6a4', '#c79a55', 2],
  ['trunk', '#f9b29c', '#c8745a', 2.4], ['motorway', '#e892a2', '#c24e6b', 2.8],
];

/** Writes text, edged with the halo color where there is one, so it reads over any part of the map. */
const writer = (c, unit, halo) => (value, x, y, color, size = 11) => {
  c.font = `${size * unit}px ui-monospace, "DejaVu Sans Mono", monospace`;
  if (halo) {
    c.strokeStyle = halo;
    c.lineWidth = 3 * unit;
    c.lineJoin = 'round';
    c.strokeText(value, x, y);
  }
  c.fillStyle = color;
  c.fillText(value, x, y);
};

/** Land, water, roads, airfields, range rings and names. The downloaded layers may not be there yet. */
function drawBackground(c, background, { width, height, unit, scale, at }, { units, mapRadiusMiles }) {
  const { lines, airports, coast = [], rivers = [], roads = [], taxiways = [], runways = [], places = [] } = background;
  const colors = palette(background);
  const text = writer(c, unit, colors.halo);
  const trace = (points) => points.forEach((point, i) => (i ? c.lineTo(...at(point)) : c.moveTo(...at(point))));
  const stroke = (paths, color, thickness) => {
    c.strokeStyle = color;
    c.lineWidth = thickness * unit;
    c.beginPath();
    paths.forEach(trace);
    c.stroke();
  };

  c.fillStyle = colors.land;
  c.fillRect(0, 0, width, height);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (const [name, color] of AREAS) {
    c.fillStyle = color;
    for (const rings of background[name] ?? []) {
      c.beginPath();
      rings.forEach(trace);
      c.fill('evenodd');
    }
  }
  stroke(rivers, '#aad3df', 1.6);
  stroke(coast, '#6fa8bd', 1.5);
  const sorted = ROADS.map(([kind, ...style]) => [roads.filter((r) => r.kind === kind).map((r) => r.points), ...style]);
  for (const [paths, , edge, thickness] of sorted) stroke(paths, edge, thickness + 1);
  for (const [paths, color, , thickness] of sorted) stroke(paths, color, thickness);
  stroke(taxiways, '#a9a9c4', 1);
  stroke(runways, '#8585a8', 3.5);
  for (const { kind, points } of lines) stroke([points], kind === 'coast' ? '#2f6f9f' : colors.border, kind === 'coast' ? 1.5 : 1);

  c.textAlign = 'center';
  for (const share of [0.5, 1]) {
    c.strokeStyle = colors.ring;
    c.lineWidth = unit;
    c.beginPath();
    c.arc(width / 2, height / 2, mapRadiusMiles * scale * share, 0, Math.PI * 2);
    c.stroke();
    const range = mapRadiusMiles * share * DISTANCE[units.distance];
    text(`${Number(range.toFixed(range < 10 ? 1 : 0))} ${units.distance}`, width / 2, height / 2 - mapRadiusMiles * scale * share + 12 * unit, colors.faint, 10);
  }
  text('N \u2191', 16 * unit, 16 * unit, colors.faint);

  // Keep town names off the dot that marks home.
  const taken = [[width / 2, height / 2]];
  for (const { code, at: place } of airports) {
    const [x, y] = at(place);
    taken.push([x, y + 14 * unit]);
    c.strokeStyle = colors.airport;
    c.lineWidth = 1.5 * unit;
    c.strokeRect(x - 2.5 * unit, y - 2.5 * unit, 5 * unit, 5 * unit);
    text(code, x, y + 14 * unit, colors.airport, 10);
  }
  // Largest towns first; a name that would crowd one already written is left off.
  for (const { name, at: place } of places) {
    const [x, y] = at(place);
    const half = name.length * 3 * unit;
    if (x < half || x > width - half || y < 24 * unit || y > height - 24 * unit) continue;
    if (taken.some(([tx, ty]) => Math.abs(tx - x) < half + 40 * unit && Math.abs(ty - y) < 16 * unit)) continue;
    taken.push([x, y]);
    text(name, x, y, colors.place, 10);
  }

  c.fillStyle = colors.land === LIGHT.land ? LIGHT.chosen : '#e6e8ff';
  c.beginPath();
  c.arc(width / 2, height / 2, 3.5 * unit, 0, Math.PI * 2);
  c.fill();
}

/** The map: range rings, coast and borders, airports, and the aircraft with where they have been. */
export class Radar {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.background = { lines: [], airports: [] };
    this.still = document.createElement('canvas');
    this.stillFor = null;
    this.trails = new Map();
  }

  resize(width, height) {
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  /** Called for every update, shown or not, so trails are there when the map comes up. */
  track(flights) {
    const seen = new Set();
    for (const flight of flights) {
      seen.add(flight.hex);
      const trail = this.trails.get(flight.hex) ?? [];
      trail.push(position(flight));
      if (trail.length > TRAIL_POINTS) trail.shift();
      this.trails.set(flight.hex, trail);
    }
    for (const hex of this.trails.keys()) if (!seen.has(hex)) this.trails.delete(hex);
  }

  draw({ flights, settings, selected }) {
    const { context: c, canvas } = this;
    const { width, height } = canvas;
    const { units, mapRadiusMiles } = settings;
    const colors = palette(this.background);
    // Sizes follow the screen, and never drop below their size in CSS pixels.
    const ratio = window.devicePixelRatio || 1;
    const unit = Math.max(ratio, Math.min(width / 640, height / 360));
    const scale = (Math.min(width, height) / 2 / mapRadiusMiles) * 0.9;
    const view = { width, height, unit, scale, at: ([east, north]) => [width / 2 + east * scale, height / 2 - north * scale] };
    const { at } = view;

    // Everything that stays put is drawn once and copied, which spares a Raspberry Pi.
    const stillFor = [width, height, units.distance, mapRadiusMiles].join();
    if (stillFor !== this.stillFor || this.background !== this.stillOf) {
      this.stillFor = stillFor;
      this.stillOf = this.background;
      this.still.width = width;
      this.still.height = height;
      drawBackground(this.still.getContext('2d', { alpha: false }), this.background, view, settings);
    }
    c.drawImage(this.still, 0, 0);
    c.lineJoin = 'round';
    const path = (points) => {
      c.beginPath();
      points.forEach((point) => c.lineTo(...at(point)));
      c.stroke();
    };
    const text = writer(c, unit, colors.halo);

    const labels = [];
    c.textAlign = 'left';
    for (const flight of flights) {
      const chosen = flight.hex === selected;
      const color = chosen ? colors.chosen : colors.plane;
      const trail = this.trails.get(flight.hex);
      if (trail) {
        c.strokeStyle = chosen ? colors.chosen : colors.trail;
        c.lineWidth = 1.5 * unit;
        path(trail);
      }
      const [x, y] = at(position(flight));
      c.save();
      c.translate(x, y);
      c.scale(unit, unit);
      c.fillStyle = color;
      c.beginPath();
      if (flight.track === null) c.arc(0, 0, 4, 0, Math.PI * 2);
      else {
        c.rotate((flight.track * Math.PI) / 180);
        PLANE.forEach(([px, py]) => c.lineTo(px, py));
      }
      if (colors.halo) {
        c.strokeStyle = colors.halo;
        c.lineWidth = 2;
        c.stroke();
      }
      c.fill();
      c.restore();

      // Keep the label on screen by putting it left of planes near the right edge.
      const onLeft = x > width - 90 * unit;
      c.textAlign = onLeft ? 'right' : 'left';
      const side = x + (onLeft ? -12 : 12) * unit;
      const name = flight.callsign ?? flight.registration ?? '';
      const route = flight.route ? `${flight.route.from.code}-${flight.route.to.code}` : flight.typeName ?? '';
      // Move a label up or down if it would sit on one already drawn.
      const long = Math.max(name.length * 7.5, route.length * 6.2) * unit;
      const left = onLeft ? side - long : side;
      const clear = (top) => labels.every((l) => left > l.right || left + long < l.left || Math.abs(top - l.top) >= 26 * unit);
      const shift = [0, 26, -26, 52, -52].find((dy) => clear(y + dy * unit)) ?? 0;
      const base = y + shift * unit;
      labels.push({ left, right: left + long, top: base });
      text(name, side, base - 2 * unit, color, 12);
      text(route, side, base + 11 * unit, colors.detail, 10);
    }

    // The same name (and data credit) as the panel, in the same LED lettering.
    const dot = Math.max(2, Math.round(3 * unit));
    const plot = (x, y, color) => {
      c.fillStyle = color;
      c.fillRect(x * dot, height - 8 * dot + y * dot, dot - (dot > 2 ? 1 : 0), dot - (dot > 2 ? 1 : 0));
    };
    c.globalAlpha = 0.8;
    // The panel's colors are too faint without a black background behind them.
    drawLabel(colors.halo ? (x, y, color) => plot(x, y, LABEL_ON_LIGHT[color] ?? color) : plot, 0);
    c.globalAlpha = 1;
    // Both sources ask to be credited wherever their data is shown.
    const credits = [this.background.water && '\u00a9 OpenStreetMap', settings.source === 'adsbfi' && 'ADSB.FI'].filter(Boolean);
    if (credits.length) {
      c.textAlign = 'right';
      text(credits.join(' \u00b7 '), width - 8 * unit, height - 6 * unit, colors.faint, 10);
    }

    const names = flights.map((f) => describe(f, units).name);
    canvas.setAttribute('aria-label', names.length ? `Map of ${names.join(', ')}` : 'Map, no aircraft');
  }
}

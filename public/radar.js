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

/** The map: range rings, coast and borders, airports, and the aircraft with where they have been. */
export class Radar {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.background = { lines: [], airports: [] };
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
    const { units, radiusMiles } = settings;
    // Sizes follow the screen, and never drop below their size in CSS pixels.
    const ratio = window.devicePixelRatio || 1;
    const unit = Math.max(ratio, Math.min(width / 640, height / 360));
    const scale = (Math.min(width, height) / 2 / radiusMiles) * 0.9;
    const at = ([east, north]) => [width / 2 + east * scale, height / 2 - north * scale];
    const path = (points) => {
      c.beginPath();
      points.forEach((point) => c.lineTo(...at(point)));
      c.stroke();
    };
    const text = (value, x, y, color, size = 11) => {
      c.fillStyle = color;
      c.font = `${size * unit}px ui-monospace, "DejaVu Sans Mono", monospace`;
      c.fillText(value, x, y);
    };

    c.fillStyle = '#000';
    c.fillRect(0, 0, width, height);
    c.lineJoin = 'round';
    for (const { kind, points } of this.background.lines) {
      c.strokeStyle = kind === 'coast' ? '#2f6f9f' : '#33364a';
      c.lineWidth = (kind === 'coast' ? 1.5 : 1) * unit;
      path(points);
    }

    c.strokeStyle = '#262a3a';
    c.lineWidth = unit;
    c.textAlign = 'center';
    for (const share of [0.5, 1]) {
      c.beginPath();
      c.arc(width / 2, height / 2, radiusMiles * scale * share, 0, Math.PI * 2);
      c.stroke();
      const range = radiusMiles * share * DISTANCE[units.distance];
      text(`${Number(range.toFixed(range < 10 ? 1 : 0))} ${units.distance}`, width / 2, height / 2 - radiusMiles * scale * share + 12 * unit, '#6d7290', 10);
    }
    text('N \u2191', 16 * unit, 16 * unit, '#6d7290');

    for (const { code, at: place } of this.background.airports) {
      const [x, y] = at(place);
      c.strokeStyle = '#8a8fa8';
      c.strokeRect(x - 2.5 * unit, y - 2.5 * unit, 5 * unit, 5 * unit);
      text(code, x, y + 14 * unit, '#8a8fa8', 10);
    }

    c.fillStyle = '#e6e8ff';
    c.beginPath();
    c.arc(width / 2, height / 2, 3 * unit, 0, Math.PI * 2);
    c.fill();

    const labels = [];
    c.textAlign = 'left';
    for (const flight of flights) {
      const chosen = flight.hex === selected;
      const color = chosen ? '#ffffff' : '#ffb347';
      const trail = this.trails.get(flight.hex);
      if (trail) {
        c.strokeStyle = chosen ? '#b8bdd8' : '#8a6030';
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
      text(route, side, base + 11 * unit, '#a2a7b8', 10);
    }

    // The same name (and data credit) as the panel, in the same LED lettering.
    const dot = Math.max(2, Math.round(3 * unit));
    const plot = (x, y, color) => {
      c.fillStyle = color;
      c.fillRect(x * dot, height - 8 * dot + y * dot, dot - (dot > 2 ? 1 : 0), dot - (dot > 2 ? 1 : 0));
    };
    drawLabel(plot, 0);
    if (settings.source === 'adsbfi') {
      c.textAlign = 'right';
      text('ADSB.FI', width - 8 * unit, height - 6 * unit, '#6d7290', 10);
    }

    const names = flights.map((f) => describe(f, units).name);
    canvas.setAttribute('aria-label', names.length ? `Map of ${names.join(', ')}` : 'Map, no aircraft');
  }
}

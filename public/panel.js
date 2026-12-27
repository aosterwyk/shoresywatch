import { drawLarge, drawSmall, largeWidth, toAscii } from './font.js';
import { emblem } from './emblem.js';
import { describe, metrics } from './format.js';
import { Matrix } from './matrix.js';

const WHITE = '#e6e8ff';
const AMBER = '#ffb347';
const DIM = '#6d7290';

const SCROLL_HOLD_MS = 1500;
const SCROLL_STEP_MS = 60;

const DOG = [
  '......##..',
  '#....####.',
  '#....#####',
  '.######...',
  '.######...',
  '.#.#.#.#..',
];

const NOTICES = {
  starting: ['Starting up', 'Finding the feeder'],
  'feeder-offline': ['Feeder offline', 'Retrying'],
  'no-location': ['No location', 'Set home in config'],
  'source-offline': ['No flight data', 'Retrying adsb.fi'],
  'server-offline': ['ShoresyWatch', 'Offline. Reconnecting'],
};

/** The LED sign. The wide one adds a row of metrics and one dot per aircraft. */
export class Panel {
  constructor(canvas, { wide }) {
    this.wide = wide;
    this.matrix = wide ? new Matrix(canvas, 160, 90) : new Matrix(canvas, 128, 64);
    this.canvas = canvas;
    this.startedAt = 0;
  }

  resize(width, height) {
    this.matrix.resize(width, height);
  }

  draw({ status, flight, count, index, lastSeen, settings }, now) {
    const { matrix } = this;
    matrix.clear();
    if (flight?.hex !== this.hex) {
      this.hex = flight?.hex;
      this.startedAt = now;
    }
    if (status !== 'ok') this.#notice(...NOTICES[status]);
    else if (flight) this.#flight(flight, count, index, settings.units, now);
    else this.#idle(lastSeen, settings);
    // adsb.fi asks to be credited wherever its data is shown.
    if (this.wide && settings?.source === 'adsbfi') {
      drawSmall('ADSB.FI', matrix.columns - 29, matrix.rows - 6, 1, (px, py) => matrix.set(px, py, DIM));
    }
    if (this.wide) this.#label();
    matrix.show();
  }

  /** A dog and the program's name, bottom left. */
  #label() {
    const top = this.matrix.rows - 6;
    DOG.forEach((row, y) => [...row].forEach((dot, x) => {
      if (dot === '#') this.matrix.set(1 + x, top + y, AMBER);
    }));
    drawSmall('ShoresyWatch', 14, top, 1, (px, py) => this.matrix.set(px, py, DIM));
  }

  #flight(flight, count, index, units, now) {
    const { name, second, type, story } = describe(flight, units);
    const pad = this.wide ? 4 : 2;
    const step = this.wide ? 12 : 11;
    const top = this.wide ? 5 : 3;
    for (const [x, y, color] of emblem(flight)) this.matrix.set(x + pad, y + top - 1, color);
    const beside = pad + 32 + 5;
    [name, second, type].filter(Boolean).forEach((text, i) => this.#line(text, beside, top + step * i, WHITE, now));
    const lower = this.wide ? 43 : 39;
    this.#line(story[0], pad, lower, WHITE, now);
    this.#line(story[1], pad, lower + step, WHITE, now);
    this.canvas.setAttribute('aria-label', [name, second, type, ...story].filter(Boolean).join(', '));
    if (!this.wide) return;

    metrics(flight, units).forEach(([label, unit, value], i) => {
      const x = pad + i * 39;
      drawSmall(`${label} ${unit}`, x, 68, 1, (px, py) => this.matrix.set(px, py, DIM));
      drawLarge(value, x, 75, 1, (px, py) => this.matrix.set(px, py, AMBER));
    });
    if (count > 1) {
      const gap = Math.max(1, Math.min(4, Math.floor(58 / count)));
      const left = 98 - Math.floor((count * gap) / 2);
      for (let i = 0; i < count; i++) this.matrix.set(left + i * gap, 87, i === index ? WHITE : DIM);
    }
  }

  /** One line of text, scrolling back and forth only when it does not fit. */
  #line(text, x, y, color, now) {
    const right = this.matrix.columns - 2;
    const overflow = Math.max(0, x + largeWidth(toAscii(text)) - right);
    let offset = 0;
    if (overflow) {
      const travel = overflow * SCROLL_STEP_MS;
      const time = (now - this.startedAt) % ((travel + SCROLL_HOLD_MS) * 2);
      if (time > SCROLL_HOLD_MS) offset = Math.min(overflow, (time - SCROLL_HOLD_MS) / SCROLL_STEP_MS);
      if (time > SCROLL_HOLD_MS * 2 + travel) offset = overflow - (time - SCROLL_HOLD_MS * 2 - travel) / SCROLL_STEP_MS;
    }
    drawLarge(text, x - Math.round(offset), y, 1, (px, py) => {
      if (px >= x && px < right) this.matrix.set(px, py, color);
    });
  }

  #centered(text, y, scale, color, shift = 0) {
    const x = Math.floor((this.matrix.columns - largeWidth(text, scale)) / 2) + shift;
    drawLarge(text, x, y, scale, (px, py) => this.matrix.set(px, py, color));
  }

  #notice(title, detail) {
    const middle = this.matrix.rows / 2;
    this.#centered(title, middle - 12, 1, AMBER);
    this.#centered(detail, middle + 3, 1, DIM);
    this.canvas.setAttribute('aria-label', `${title}. ${detail}.`);
  }

  #idle(lastSeen, settings) {
    const date = new Date();
    const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hourCycle: settings.clock24h ? 'h23' : 'h12' })
      .replace(/\u202f/g, ' ');
    // The clock drifts a little each minute so a monitor left on overnight does not burn in.
    const shift = (date.getMinutes() % 7) - 3;
    const top = (this.wide ? 18 : 8) + (date.getMinutes() % 3);
    this.#centered(time, top, this.wide ? 3 : 2, WHITE, shift);
    this.#centered('Clear skies', top + (this.wide ? 34 : 24), 1, AMBER, shift);
    if (lastSeen) this.#centered(`Last: ${lastSeen}`.slice(0, this.wide ? 26 : 21), top + (this.wide ? 46 : 36), 1, DIM, shift);
    this.canvas.setAttribute('aria-label', 'No aircraft overhead');
  }
}

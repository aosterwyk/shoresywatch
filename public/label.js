import { isBrodyDay } from './brody.js';
import { drawSmall } from './font.js';

const AMBER = '#ffb347';
const DIM = '#6d7290';
const BALL = '#c8e63c';
const WHITE = '#ffffff';

const DOG = [
  '......##..',
  '#....####.',
  '#....#####',
  '.######...',
  '.######...',
  '.#.#.#.#..',
];

const TENNIS_BALL = [
  '..####..',
  '.w####w.',
  '##w##w##',
  '##w##w##',
  '.w####w.',
  '..####..',
];

/** Add ?brody to the address to see the special day. */
const preview = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('brody');

export function title(date = new Date()) {
  return preview() || isBrodyDay(date)
    ? { name: 'Brody Watch', icon: TENNIS_BALL, left: 2, color: BALL }
    : { name: 'Shoresy Watch', icon: DOG, left: 1, color: AMBER };
}

/** The icon and program name, six pixels high, starting at the left edge. */
export function drawLabel(plot, top) {
  const { name, icon, left, color } = title();
  icon.forEach((row, y) => [...row].forEach((dot, x) => {
    if (dot !== '.') plot(left + x, top + y, dot === 'w' ? WHITE : color);
  }));
  drawSmall(name, 14, top, 1, (x, y) => plot(x, y, DIM));
}

import { drawSmall } from './font.js';

const SIZE = 32;

/** Main livery colors, lightened where the real one would vanish on black. */
const COLORS = {
  AAL: '#3f8fd8', AAY: '#f7941d', ACA: '#e8303a', AFR: '#3558d6', AIC: '#e0322c', AMX: '#2f63c9', ANA: '#2a62d8',
  ANZ: '#8a94a6', ASA: '#1f8fb5', ASH: '#4678c8', AUA: '#e2202c', AVA: '#e0262d', BAW: '#3b64c4', CAL: '#d9578f',
  CCA: '#e0262d', CES: '#2f63c9', CPA: '#0f8f86', CSN: '#1a8fcc', DAL: '#d8203c', DLH: '#f5ae1b', EDV: '#d8203c',
  EIN: '#12a06c', EJA: '#b08d57', ENY: '#3f8fd8', ETD: '#c39a4a', EVA: '#12905a', EZY: '#ff6b13', FDX: '#8b4fd0',
  FFT: '#1f9d55', GTI: '#c9a24b', HAL: '#b0429a', IBE: '#d8232a', JAL: '#e0202c', JBU: '#2f78d8', JIA: '#3f8fd8',
  KAL: '#3a3cf0', KLM: '#20a4e0', NKS: '#ffe600', PDT: '#3f8fd8', QFA: '#e4262c', QTR: '#a02a5c', QXE: '#1f8fb5',
  RPA: '#5a86c8', RYR: '#2f63d0', SAS: '#3b62c8', SIA: '#f0a81e', SKW: '#4a80c8', SWA: '#f9b612', SWR: '#e2202c',
  TAP: '#19a05a', THY: '#e0202c', UAE: '#e0282c', UAL: '#2f66d0', UPS: '#c58a2a', VIR: '#e0204c', VOI: '#c0d62f',
  WJA: '#19a8a8',
};

const PLANE = [[16, 1], [18, 6], [18, 12], [31, 20], [31, 23], [18, 19], [17.5, 26], [22, 29], [22, 31], [16, 29.5], [10, 31], [10, 29], [14.5, 26], [14, 19], [1, 23], [1, 20], [14, 12], [14, 6]];
const FIN = [[17, 1], [28, 1], [31, 31], [1, 31]];

const logos = new Map();

/** The user's own picture for an airline, public/logos/KAL.png, as LED pixels; null until loaded or if absent. */
function logo(code) {
  if (!logos.has(code)) {
    logos.set(code, null);
    const image = new Image();
    image.onload = () => {
      const context = sketch();
      const scale = SIZE / Math.max(image.width, image.height);
      const [width, height] = [image.width * scale, image.height * scale];
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
      logos.set(code, read(context));
    };
    image.src = `/logos/${code}.png`;
  }
  return logos.get(code);
}

function sketch() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function read(context) {
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = data.subarray(i, i + 4);
    // Near-black would read as an unlit LED anyway, so leave it out.
    if (a > 110 && r + g + b > 60) pixels.push([(i / 4) % SIZE, Math.floor(i / 4 / SIZE), `rgb(${r},${g},${b})`]);
  }
  return pixels;
}

function shape(points, color, degrees = 0) {
  const context = sketch();
  context.translate(SIZE / 2, SIZE / 2);
  context.rotate((degrees * Math.PI) / 180);
  context.translate(-SIZE / 2, -SIZE / 2);
  context.fillStyle = color;
  context.beginPath();
  points.forEach(([x, y]) => context.lineTo(x, y));
  context.fill();
  return read(context).map(([x, y]) => [x, y, color]);
}

const shapes = new Map();
function cached(key, make) {
  if (!shapes.has(key)) shapes.set(key, make());
  return shapes.get(key);
}

function helicopter() {
  const context = sketch();
  context.strokeStyle = context.fillStyle = '#ffb347';
  context.lineWidth = 2;
  context.fillRect(3, 6, 26, 2);
  context.fillRect(15, 6, 2, 6);
  context.beginPath();
  context.ellipse(13, 17, 9, 6, 0, 0, Math.PI * 2);
  context.fill();
  context.fillRect(18, 14, 12, 3);
  context.fillRect(28, 10, 2, 8);
  context.fillRect(5, 26, 17, 2);
  context.fillRect(9, 22, 2, 4);
  context.fillRect(16, 22, 2, 4);
  return read(context).map(([x, y]) => [x, y, '#ffb347']);
}

/** Lit pixels, as [x, y, color], of the 32x32 emblem for a flight. */
export function emblem(flight) {
  const { airline } = flight;
  if (airline) {
    const own = logo(airline.code);
    if (own) return own;
    return cached(airline.code, () => {
      const color = COLORS[airline.code] ?? '#6f8fc0';
      const pixels = new Map(shape(FIN, color).map((p) => [`${p[0]},${p[1]}`, p]));
      // Dark letters cut out of the fin stay readable on every color.
      drawSmall(airline.iata ?? '', 14, 18, 2, (x, y) => pixels.delete(`${x},${y}`));
      return [...pixels.values()];
    });
  }
  if (flight.category === 'A7') return cached('helicopter', helicopter);
  const heading = Math.round((flight.track ?? 0) / 15) * 15;
  return cached(`plane${heading}`, () => shape(PLANE, '#ffb347', heading));
}

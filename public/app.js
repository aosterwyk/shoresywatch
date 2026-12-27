import { compass, describe, distance, metrics } from './format.js';
import { Panel } from './panel.js';

const SILENCE_MS = 15_000;
const FRAME_MS = 50;

const mode = { '/wall': 'wall', '/mobile': 'mobile' }[location.pathname]
  ?? (matchMedia('(pointer: coarse), (max-width: 899px)').matches ? 'mobile' : 'wall');
document.body.className = mode;

const canvas = document.querySelector('#panel');
const list = document.querySelector('#flights');
const summary = document.querySelector('#summary');
const panel = new Panel(canvas, { wide: mode === 'wall' });

let state = null;
let current = null;
let switchedAt = 0;
let pinned = null;
let lastSeen = null;
let lastMessage = Date.now();
const lastShown = new Map();

/** Shows whichever aircraft has waited longest, so a new arrival is always next. */
function chooseFlight(now) {
  const { flights, settings } = state;
  if (pinned && !flights.some((f) => f.hex === pinned)) pinned = null;
  const present = flights.some((f) => f.hex === current);
  if (pinned) {
    current = pinned;
  } else if (!present || now - switchedAt >= settings.secondsPerFlight * 1000) {
    const waited = (flight) => lastShown.get(flight.hex) ?? -1;
    current = flights.reduce((best, f) => (!best || waited(f) < waited(best) ? f : best), null)?.hex ?? null;
    switchedAt = now;
  }
  if (current) lastShown.set(current, now);
  for (const hex of lastShown.keys()) if (!flights.some((f) => f.hex === hex)) lastShown.delete(hex);
}

function frame(now) {
  const silent = Date.now() - lastMessage > SILENCE_MS;
  const status = silent ? 'server-offline' : state?.status ?? 'starting';
  if (state) chooseFlight(now);
  const index = state ? state.flights.findIndex((f) => f.hex === current) : -1;
  const flight = state?.flights[index];
  if (flight) lastSeen = describe(flight, state.settings.units).name;
  panel.draw({ status, flight, index, count: state?.flights.length, lastSeen, settings: state?.settings }, now);
}

function row() {
  const item = document.createElement('li');
  item.innerHTML = `<button type="button"><span class="name"></span><span class="distance"></span>
    <span class="detail"></span><span class="direction"></span><span class="metrics"></span></button>`;
  item.firstChild.addEventListener('click', () => {
    pinned = pinned === item.dataset.hex ? null : item.dataset.hex;
    renderList();
  });
  return item;
}

function renderList() {
  const { status, flights, total, settings } = state;
  const { units } = settings;
  document.querySelector('#credit').hidden = settings.source !== 'adsbfi';
  summary.textContent = status !== 'ok' ? 'Waiting for flight data'
    : total === 0 ? `Nothing within ${settings.radiusMiles} miles`
    : `${total} within ${settings.radiusMiles} miles${total > flights.length ? `, nearest ${flights.length} shown` : ''}`;

  const rows = new Map([...list.children].map((item) => [item.dataset.hex, item]));
  flights.forEach((flight, i) => {
    const item = rows.get(flight.hex) ?? row();
    rows.delete(flight.hex);
    item.dataset.hex = flight.hex;
    const { name, second, type } = describe(flight, units);
    const set = (selector, text) => { item.querySelector(selector).textContent = text; };
    set('.name', flight.airline ? `${name} ${flight.callsign.slice(3)}` : name);
    set('.distance', distance(flight, units));
    set('.detail', [flight.route || !flight.airline ? second : '', type].filter(Boolean).join(' · '));
    set('.direction', compass(flight.bearing));
    item.querySelector('.metrics').replaceChildren(...metrics(flight, units).map(([label, unit, value]) => {
      const cell = document.createElement('span');
      const caption = document.createElement('small');
      caption.textContent = `${label} ${unit}`;
      cell.append(caption, value);
      return cell;
    }));
    item.firstChild.setAttribute('aria-pressed', flight.hex === pinned);
    if (list.children[i] !== item) list.insertBefore(item, list.children[i] ?? null);
  });
  for (const item of rows.values()) item.remove();
}

function connect() {
  const source = new EventSource('/api/stream');
  source.onmessage = (event) => {
    state = JSON.parse(event.data);
    lastMessage = Date.now();
    if (mode === 'mobile') renderList();
  };
  // EventSource gives up for good after some errors, so replace it if it closes or goes quiet.
  const watchdog = setInterval(() => {
    if (source.readyState !== EventSource.CLOSED && Date.now() - lastMessage < SILENCE_MS * 2) return;
    clearInterval(watchdog);
    source.close();
    lastMessage = Math.max(lastMessage, Date.now() - SILENCE_MS - 1);
    connect();
  }, 5000);
}

function resize() {
  const box = canvas.parentElement;
  const twoColumns = mode === 'mobile' && getComputedStyle(box).display === 'grid';
  const width = twoColumns ? box.clientWidth * 0.6 : box.clientWidth;
  panel.resize(width, mode === 'wall' ? window.innerHeight : Infinity);
}

if (mode === 'wall') {
  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  });
}
addEventListener('resize', resize);
resize();
connect();
setInterval(() => frame(performance.now()), FRAME_MS);

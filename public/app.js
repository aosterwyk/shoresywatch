import { compass, describe, distance, metrics } from './format.js';
import { title } from './label.js';
import { Panel } from './panel.js';
import { Radar } from './radar.js';
import { MAP, Rotation } from './rotation.js';
import { settingsMenu } from './settings.js';
import { statsView } from './stats.js';

const SILENCE_MS = 15_000;
const FRAME_MS = 50;

const mode = { '/wall': 'wall', '/mobile': 'mobile' }[location.pathname]
  ?? (matchMedia('(pointer: coarse), (max-width: 899px)').matches ? 'mobile' : 'wall');
document.body.className = mode;

const canvas = document.querySelector('#panel');
const list = document.querySelector('#flights');
const summary = document.querySelector('#summary');
const mapCanvas = document.querySelector('#map');
const viewButtons = [...document.querySelectorAll('#views button')];
const heading = document.querySelector('h1');
const radar = new Radar(mapCanvas);
const rotation = new Rotation();
const panel = new Panel(canvas, { wide: mode === 'wall' });
const showSettings = mode === 'mobile' ? settingsMenu() : null;
const refreshStats = statsView();
const statsSection = document.querySelector('#stats');

let state = null;
let current = null;
let pinned = null;
let lastSeen = null;
let commit;
let lastMessage = Date.now();
let view = [MAP, 'stats'].includes(localStorage.getItem('view')) ? localStorage.getItem('view') : 'panel';
/** Which map has been fetched: the server's number goes up when a better one arrives. */
let mapLoaded = null;
let mapAsked = 0;
let mapDrawn = '';

/** What to show now: an aircraft's hex code, or the map (monitor only). */
function choose(now) {
  const { flights, settings } = state;
  if (pinned && !flights.some((f) => f.hex === pinned)) pinned = null;
  const secondsPerMap = mode === 'wall' ? settings.secondsPerMap : 0;
  const next = rotation.next(now, flights.map((f) => f.hex), { ...settings, secondsPerMap });
  current = pinned ?? next;
}

/** The map background needs home to be known, so ask again until it is. */
async function loadMap() {
  const version = state?.mapVersion ?? 0;
  if (mapLoaded === version || Date.now() - mapAsked < 5000) return;
  mapAsked = Date.now();
  try {
    const response = await fetch('/api/map');
    if (!response.ok) return;
    radar.background = await response.json();
    mapLoaded = version;
  } catch {
    // Tried again on a later frame.
  }
}

function show(map, stats) {
  mapCanvas.hidden = !map;
  statsSection.hidden = !stats;
  canvas.hidden = map || stats;
  list.hidden = stats;
}

function frame(now) {
  const silent = Date.now() - lastMessage > SILENCE_MS;
  const status = silent ? 'server-offline' : state?.status ?? 'starting';
  if (state) choose(now);
  // Phones and tablets show the map when asked; the monitor visits it in turn.
  const mapWanted = mode === 'mobile' ? view === MAP : status === 'ok' && current === MAP;
  const statsWanted = mode === 'mobile' && view === 'stats';
  show(mapWanted, statsWanted);
  const name = title().name;
  if (document.title !== name) {
    document.title = name;
    heading.textContent = name === 'Brody Watch' ? `\u{1F3BE} ${name}` : name;
  }
  if (statsWanted) {
    refreshStats();
    return;
  }
  if (mapWanted) {
    loadMap();
    // Redraw only when something changed, which spares a Raspberry Pi.
    const key = [lastMessage, pinned, mapCanvas.width, mapCanvas.height, mapLoaded, name].join();
    if (state && key !== mapDrawn) {
      mapDrawn = key;
      radar.draw({ flights: state.flights, settings: state.settings, selected: pinned });
    }
    return;
  }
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
    // New code on the server means this page is out of date too, including the Pi's screen.
    commit ??= state.app.commit;
    if (commit !== state.app.commit) location.reload();
    lastMessage = Date.now();
    radar.track(state.flights);
    if (mode === 'mobile') {
      renderList();
      showSettings(state);
    }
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
  if (mode === 'wall') radar.resize(window.innerWidth, window.innerHeight);
  else radar.resize(width, Math.min(width * 0.8, window.innerHeight * 0.6));
  mapDrawn = '';
}

if (mode === 'wall') {
  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  });
}
const markView = () => {
  for (const button of viewButtons) button.setAttribute('aria-pressed', button.dataset.view === view);
};
for (const button of viewButtons) {
  button.addEventListener('click', () => {
    view = button.dataset.view;
    localStorage.setItem('view', view);
    markView();
  });
}
markView();
addEventListener('resize', resize);
resize();
connect();
setInterval(() => frame(performance.now()), FRAME_MS);

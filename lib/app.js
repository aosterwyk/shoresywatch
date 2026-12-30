import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { AdsbFi, MIN_POLL_SECONDS } from './adsbfi.js';
import { loadConfig } from './config.js';
import { createControls } from './control.js';
import { Feeder } from './feeder.js';
import { flightsOverhead, identify, within } from './flights.js';
import { LocalMap } from './localmap.js';
import { mapAround } from './map.js';
import { loadReference } from './reference.js';
import { SbsFeed } from './sbs.js';
import { Stats } from './stats.js';
import { version } from './update.js';

const ROOT = new URL('../', import.meta.url);
const PUBLIC = fileURLToPath(new URL('public/', ROOT));
const PAGES = new Set(['/', '/wall', '/mobile']);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const config = loadConfig(ROOT);
const reference = loadReference(ROOT);
const isPublic = config.source === 'adsbfi';
const SOURCES = {
  adsbfi: ['adsb.fi (https://adsb.fi)', () => new AdsbFi(config)],
  fr24: [`FR24 feeder, ${config.fr24Address}`, () => new SbsFeed(config.fr24Address)],
  ultrafeeder: [`ultrafeeder, ${config.ultrafeederUrl}`, () => new Feeder(config.ultrafeederUrl)],
  feeder: ['your ADS-B feeder', () => new Feeder(config.feederUrl)],
};
const [sourceName, createSource] = SOURCES[config.source];
const source = createSource();
const pollSeconds = isPublic ? Math.max(config.pollSeconds, MIN_POLL_SECONDS) : config.pollSeconds;
const listeners = new Set();
const stats = new Stats();
const localMap = new LocalMap(ROOT, config);
const controls = createControls({ root: ROOT, config });
// Read once at startup: it names the code that is running, not what is on disk now.
const app = { ...(await version(ROOT)), started: Date.now() };

let failures = 0;
let map = null;
let mapVersion = 0;
let lastError = null;
let state = snapshot('starting', { total: 0, flights: [] });

function snapshot(status, overhead) {
  return {
    status,
    ...overhead,
    app,
    settings: {
      units: config.units,
      radiusMiles: config.radiusMiles,
      mapRadiusMiles: config.mapRadiusMiles,
      secondsPerFlight: config.secondsPerFlight,
      // No time for the map keeps it off the monitor view.
      secondsPerMap: config.wallMap ? config.secondsPerMap : 0,
      maxFlights: config.maxFlights,
      clock24h: config.clock24h,
      source: config.source,
    },
    mapVersion: localMap.version,
  };
}

async function poll() {
  try {
    const aircraft = await source.poll();
    if (lastError) console.log('Flight data is back.');
    failures = 0;
    lastError = null;
    const home = config.home.lat !== null ? config.home : source.location;
    if (home) stats.record(within(aircraft, home, config).map(({ raw }) => identify(raw, reference)));
    state = home
      ? snapshot('ok', flightsOverhead(aircraft, home, config, reference))
      : snapshot('no-location', { total: 0, flights: [] });
  } catch (err) {
    failures++;
    if (err.message !== lastError) console.error(err.message);
    lastError = err.message;
    // One slow answer is normal on a busy Pi, so keep the last picture briefly.
    if (failures >= 3) state = snapshot(isPublic ? 'source-offline' : 'feeder-offline', { total: 0, flights: [] });
  }
  const message = `data: ${JSON.stringify(state)}\n\n`;
  for (const response of listeners) response.write(message);
  // Back off while a public service is refusing or unreachable.
  const wait = isPublic && failures ? Math.min(60, pollSeconds * 2 ** failures) : pollSeconds;
  setTimeout(poll, wait * 1000);
}

function stream(request, response) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'X-Accel-Buffering': 'no',
  });
  response.write(`data: ${JSON.stringify(state)}\n\n`);
  listeners.add(response);
  request.on('close', () => listeners.delete(response));
}

async function serveFile(pathname, response) {
  const file = path.join(PUBLIC, PAGES.has(pathname) ? 'index.html' : path.normalize(pathname));
  const type = TYPES[path.extname(file)];
  if (!file.startsWith(PUBLIC) || !type) return notFound(response);
  try {
    const body = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    response.end(body);
  } catch {
    notFound(response);
  }
}

/** Built on the first request, once home is known. */
function sendMap(response) {
  const home = config.home.lat !== null ? config.home : source.location;
  if (!home) {
    response.writeHead(503, { 'Content-Type': 'text/plain' });
    return response.end('Home is not known yet');
  }
  try {
    if (!map || mapVersion !== localMap.version) {
      mapVersion = localMap.version;
      // Compressed once: a city's map is several megabytes of text.
      map = gzipSync(JSON.stringify(mapAround(home, config.mapRadiusMiles, ROOT, localMap.layers)));
    }
  } catch (err) {
    console.error(`Could not build the map: ${err.message}`);
    response.writeHead(500);
    return response.end();
  }
  // Every browser accepts gzip.
  response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store' });
  response.end(map);
}

const ACTIONS = {
  '/api/restart': () => controls.restart(),
  '/api/update': () => controls.update(),
  '/api/max-flights': (body) => controls.setMaxFlights(body),
};

function reply(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function act(request, response, action) {
  // Requiring JSON stops other websites from pressing these buttons through a visitor's browser.
  if (!request.headers['content-type']?.startsWith('application/json')) return reply(response, 415, { message: 'Send JSON.' });
  let body = null;
  try {
    let text = '';
    for await (const chunk of request) {
      text += chunk;
      if (text.length > 1000) return reply(response, 413, { message: 'Too long.' });
    }
    body = JSON.parse(text || '{}');
  } catch {
    return reply(response, 400, { message: 'That was not JSON.' });
  }
  const [status, result] = await action(body ?? {});
  // Show a changed setting to pages that load before the next poll.
  state.settings.maxFlights = config.maxFlights;
  return reply(response, status, result);
}

function notFound(response) {
  response.writeHead(404, { 'Content-Type': 'text/plain' });
  response.end('Not found');
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    return notFound(response);
  }
  if (request.method === 'POST' && Object.hasOwn(ACTIONS, pathname)) return act(request, response, ACTIONS[pathname]);
  if (request.method !== 'GET' || pathname.includes('\0')) return notFound(response);
  if (pathname === '/api/stream') return stream(request, response);
  if (pathname === '/api/map') return sendMap(response);
  if (pathname === '/api/stats') return reply(response, 200, stats.summary());
  if (pathname === '/api/state') {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return response.end(JSON.stringify(state));
  }
  return serveFile(pathname, response);
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Set another "port" in config.json.` : err.message);
  process.exit(1);
});
server.listen(config.port, () => {
  console.log(`Shoresy Watch is on http://localhost:${config.port}`);
  console.log(`Flight data: ${sourceName}`);
  // Only feeders that publish their location can do without "home".
  if ((isPublic || config.source === 'fr24') && config.home.lat === null) console.log('Set "home" in config.json to your latitude and longitude.');
  localMap.load();
  poll();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

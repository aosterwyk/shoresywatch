// Runs the app against a pretend feeder near Los Angeles, so it can be seen without a receiver.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const HOME = { lat: 33.96, lon: -118.36 };
const started = Date.now();

/** hex, callsign, type, category, position relative to home, track, knots, feet, feet per minute */
const TRAFFIC = [
  ['71c010', 'KAL11', 'B748', 'A5', 0.03, 0.12, 263, 160, 3200, -720],
  ['a11111', 'AAL114', 'A21N', 'A3', -0.02, -0.09, 80, 210, 4100, 1900],
  ['a22222', 'N172SP', 'C172', 'A1', 0.08, -0.03, 120, 95, 2500, 0],
  ['a33333', 'N911LA', 'AS50', 'A7', -0.05, 0.04, 20, 80, 900, 0],
  ['a44444', 'SWA1094', 'B38M', 'A3', 0.02, -0.1, 50, 410, 24000, 1200],
];

const feeder = http.createServer((request, response) => {
  const seconds = (Date.now() - started) / 1000;
  const aircraft = TRAFFIC.map(([hex, flight, t, category, north, east, track, gs, alt_baro, baro_rate]) => {
    const flown = ((seconds % 240) * gs) / 3600 / 60;
    const angle = (track * Math.PI) / 180;
    return {
      hex, flight: flight.padEnd(8), r: flight.startsWith('N') ? flight : undefined, t, category, track, gs, alt_baro, baro_rate, seen_pos: 0.5,
      lat: HOME.lat + north + Math.cos(angle) * flown,
      lon: HOME.lon + east + (Math.sin(angle) * flown) / Math.cos((HOME.lat * Math.PI) / 180),
    };
  });
  const body = request.url.endsWith('/receiver.json') ? HOME : { now: Date.now() / 1000, aircraft };
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
});

feeder.listen(0, '127.0.0.1', () => {
  const app = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    stdio: 'inherit',
    env: { ...process.env, SHORESYWATCH_NO_UPDATE: '1', SHORESYWATCH_DEMO: '1', SHORESYWATCH_FEEDER_URL: `http://127.0.0.1:${feeder.address().port}/data/` },
  });
  app.on('exit', (code) => process.exit(code ?? 0));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.kill());
});

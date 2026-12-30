import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { AdsbFi } from '../lib/adsbfi.js';
import { loadConfig, validate } from '../lib/config.js';
import { createControls } from '../lib/control.js';
import { LocalMap, stitch } from '../lib/localmap.js';
import { Stats } from '../lib/stats.js';
import { Feeder, feederBases } from '../lib/feeder.js';
import { currentLeg, flightsOverhead } from '../lib/flights.js';
import { loadReference } from '../lib/reference.js';
import { SbsFeed, sbsAddress } from '../lib/sbs.js';
import { describe, metrics } from '../public/format.js';
import { isBrodyDay } from '../public/brody.js';
import { MAP, Rotation } from '../public/rotation.js';
import { position } from '../public/radar.js';
import { mapAround } from '../lib/map.js';
import { update } from '../lib/update.js';

const ROOT = new URL('../', import.meta.url);
const reference = loadReference(ROOT);
const HOME = { lat: 33.96, lon: -118.36 };
const units = { altitude: 'ft', speed: 'mph', distance: 'mi', verticalRate: 'fpm' };
const config = { radiusMiles: 15, minAltitudeFt: 0, maxAltitudeFt: 60000, maxFlights: 5 };
const korean = { hex: '71c010', flight: 'KAL11   ', t: 'B748', lat: 33.97, lon: -118.25, alt_baro: 3200, gs: 160, track: 263, baro_rate: -720 };
const overhead = (aircraft, overrides) => flightsOverhead(aircraft, HOME, { ...config, ...overrides }, reference);

test('reproduces the FlightWall example from local data alone', () => {
  const { flights: [flight] } = overhead([korean]);
  assert.deepEqual(describe(flight, units), {
    name: 'Korean', second: 'ICN-LAX', type: '747-8', story: ['Arriving from', 'Incheon Intl'],
  });
});

test('finds the first, last and missing keys in the sorted files', () => {
  const keys = gunzipSync(readFileSync(new URL('data/aircraft.tsv.gz', ROOT))).toString().trimEnd().split('\n').map((line) => line.split('\t')[0]);
  for (const key of [keys[0], keys[1], keys.at(-2), keys.at(-1)]) assert.notDeepEqual(reference.aircraft(key), {}, key);
  assert.deepEqual(reference.aircraft('ZZZZZZ'), {});
  assert.deepEqual(reference.aircraft('000000'), {});
  assert.equal(reference.route('KAL11').length, 2);
  assert.equal(reference.route('KAL99999'), null);
});

test('leaves out aircraft that are grounded, stale, distant, outside the altitude band or unlocated', () => {
  const { total } = overhead([
    { ...korean, alt_baro: 'ground' },
    { ...korean, seen_pos: 90 },
    { ...korean, lat: 40 },
    { ...korean, alt_baro: 1000 },
    { ...korean, lat: undefined },
  ], { minAltitudeFt: 2000 });
  assert.equal(total, 0);
});

test('sorts nearest first and reports how many were cut', () => {
  const at = (hex, lon) => ({ ...korean, hex, lon });
  const { flights, total } = overhead([at('c', -118.2), at('a', -118.35), at('b', -118.3)], { maxFlights: 2 });
  assert.deepEqual(flights.map((f) => f.hex), ['a', 'b']);
  assert.equal(total, 3);
});

test('a bare aircraft with no callsign or database entry still displays', () => {
  const { flights: [flight] } = overhead([{ hex: '~abc123', lat: 33.97, lon: -118.36 }]);
  assert.equal(describe(flight, units).name, 'Unknown');
  assert.deepEqual(metrics(flight, units).map((m) => m[2]), ['--', '--', '--', '--']);
});

test('picks the leg being flown and rejects routes that do not fit', () => {
  const LAX = { code: 'LAX', lat: 33.94, lon: -118.4 };
  const DEN = { code: 'DEN', lat: 39.86, lon: -104.67 };
  const JFK = { code: 'JFK', lat: 40.64, lon: -73.78 };
  const LHR = { code: 'LHR', lat: 51.47, lon: -0.45 };
  const leg = (stops, aircraft) => currentLeg(stops, aircraft);
  const near = { ...HOME, track: 80 };
  assert.equal(leg([DEN, LAX, JFK], { ...near, verticalRate: 2000 }).phase, 'departing');
  assert.equal(leg([DEN, LAX, JFK], { ...near, verticalRate: -800 }).phase, 'arriving');
  assert.equal(leg([JFK, LHR], { ...near, verticalRate: 0 }), null);
  const kansas = { lat: 38.5, lon: -98, track: 270, verticalRate: 0 };
  assert.equal(leg([LAX, JFK, LAX], kansas).to.code, 'LAX');
  assert.equal(leg([LAX, JFK], kansas), null);
});

test('private owners stay off the wall, organisations do not', () => {
  const owned = (ownOp) => overhead([{ ...korean, hex: '~1', flight: 'N1', ownOp }]).flights[0].operator;
  assert.equal(owned('SMITH JOHN A'), null);
  assert.equal(owned('LOS ANGELES COUNTY SHERIFF'), 'LOS ANGELES COUNTY SHERIFF');
});

test('accepts a feeder address in any of the forms people paste', () => {
  assert.deepEqual(feederBases('http://pi:8080/data/aircraft.json'), ['http://pi:8080/data/']);
  assert.equal(feederBases('192.168.1.5:8080')[0], 'http://192.168.1.5:8080/data/');
  assert.equal(feederBases('http://pi/tar1090/')[0], 'http://pi/tar1090/data/');
  assert.deepEqual(feederBases('/run/readsb'), ['/run/readsb/']);
});

test('reads aircraft and location over HTTP and reports an unreachable feeder', async () => {
  const server = http.createServer((request, response) =>
    response.end(JSON.stringify(request.url.endsWith('receiver.json') ? HOME : { now: 1, aircraft: [korean] })));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const feeder = new Feeder(`127.0.0.1:${server.address().port}`);
  assert.equal((await feeder.poll()).length, 1);
  assert.deepEqual(feeder.location, HOME);
  server.close();
  server.closeAllConnections();
  await assert.rejects(feeder.poll(), /No feeder answered/);
});

test('config mistakes are named', () => {
  const good = loadConfig(ROOT);
  assert.throws(() => validate({ ...good, radiusMiles: '15' }), /radiusMiles/);
  assert.throws(() => validate({ ...good, wallMap: 'yes' }), /wallMap/);
  assert.throws(() => validate({ ...good, home: { lat: 1, lon: null } }), /home\.lat/);
  assert.throws(() => validate({ ...good, units: { ...units, speed: 'knots' } }), /units\.speed/);
});

test('public source sends a rounded position and reads the aircraft list', async () => {
  let asked;
  const server = http.createServer((request, response) => {
    asked = request.url;
    if (asked.includes('/lat/0.00/')) return response.writeHead(429).end();
    response.end(JSON.stringify({ now: 1, ac: [korean] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v3`;
  const source = new AdsbFi({ home: { lat: 33.963456, lon: -118.357891 }, radiusMiles: 15 }, base);
  assert.equal((await source.poll()).length, 1);
  assert.equal(asked, '/api/v3/lat/33.96/lon/-118.36/dist/15');
  await assert.rejects(new AdsbFi({ home: { lat: 0, lon: 0 }, radiusMiles: 15 }, base).poll(), /429/);
  assert.deepEqual(await new AdsbFi({ home: { lat: null, lon: null }, radiusMiles: 15 }, base).poll(), []);
  server.close();
  server.closeAllConnections();
});

/** A BaseStation line with only the named fields filled in. */
function sbs(hex, fields) {
  const line = Array(22).fill('');
  line.splice(0, 5, 'MSG', '3', '1', '1', hex);
  for (const [index, value] of Object.entries(fields)) line[index] = value;
  return `${line.join(',')}\r\n`;
}

test('merges FR24 BaseStation lines from a socket into aircraft', async () => {
  const text = sbs('71C010', { 10: 'KAL11   ' }) + 'junk\r\n' + sbs('71C010', { 11: '3200', 14: '33.97', 15: '-118.25', 21: '0' })
    + sbs('71C010', { 12: '160', 13: '263', 16: '-720' });
  const server = net.createServer((socket) => {
    socket.write(text.slice(0, 40));
    setTimeout(() => socket.write(text.slice(40)), 20);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const feed = new SbsFeed(`127.0.0.1:${server.address().port}`);
  await feed.poll();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const { flights: [flight] } = overhead(await feed.poll());
  assert.equal(describe(flight, units).second, 'ICN-LAX');
  assert.deepEqual([flight.altitude, flight.speed, flight.track, flight.verticalRate], [3200, 160, 263, -720]);
  assert.deepEqual(await feed.poll(Date.now() + 61_000), []);
  feed.close();
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(feed.poll(), /No FR24 data/);
});

test('FR24 ground reports and addresses', () => {
  const feed = new SbsFeed('');
  feed.read(sbs('ABCDEF', { 14: '33.96', 15: '-118.36', 21: '-1' }));
  assert.equal(feed.aircraft.get('abcdef').alt_baro, 'ground');
  feed.read(sbs('ABCDEF', { 11: '500', 21: '0' }));
  assert.equal(feed.aircraft.get('abcdef').alt_baro, 500);
  assert.deepEqual(sbsAddress('192.168.1.5'), { host: '192.168.1.5', port: 30003 });
  assert.deepEqual(sbsAddress(''), { host: 'localhost', port: 30003 });
  assert.throws(() => sbsAddress('http://pi/data'), /fr24Address/);
});

test('Brody Watch comes once or twice every month', () => {
  let months = 0;
  let twice = 0;
  for (let year = 2026; year < 2126; year++) {
    for (let month = 0; month < 12; month++, months++) {
      let days = 0;
      for (let day = 1; day <= new Date(year, month + 1, 0).getDate(); day++) days += isBrodyDay(new Date(year, month, day));
      assert.ok(days === 1 || days === 2, `${year}-${month + 1} had ${days}`);
      if (days === 2) twice++;
    }
  }
  assert.ok(twice / months > 0.08 && twice / months < 0.22, `two days in ${twice} of ${months} months`);
});

test('the monitor goes round the aircraft, then the map, and a newcomer goes next', () => {
  const rotation = new Rotation();
  const times = { secondsPerFlight: 8, secondsPerMap: 5 };
  const at = (seconds, hexes = ['a', 'b']) => rotation.next(seconds * 1000, hexes, times);
  assert.deepEqual([at(1), at(9), at(17), at(21), at(22), at(30)], ['a', 'b', MAP, MAP, 'a', 'b']);
  assert.equal(at(38, ['a', 'b', 'c']), 'c');
  assert.equal(at(46, []), null);
  const without = new Rotation();
  const off = { secondsPerFlight: 8, secondsPerMap: 0 };
  assert.deepEqual([1, 9, 17].map((s) => without.next(s * 1000, ['a', 'b'], off)), ['a', 'b', 'a']);
});

test('the map has nearby coast and airports, placed relative to home', () => {
  const { lines, airports } = mapAround(HOME, 15, ROOT);
  assert.ok(lines.some((line) => line.kind === 'coast'));
  const lax = airports.find((a) => a.code === 'LAX');
  assert.ok(lax.at[0] < -1 && Math.abs(lax.at[1]) < 3, `LAX at ${lax.at}`);
  assert.ok(airports.every((a) => Math.hypot(...a.at) < 60));
  const [east, north] = position({ distance: 10, bearing: 90 });
  assert.ok(Math.abs(east - 10) < 1e-9 && Math.abs(north) < 1e-9);
});

test('auto-update pulls when it can and carries on when it cannot', async () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'shoresywatch-test-'));
  const git = (folder, ...args) => execFileSync('git', ['-C', path.join(scratch, folder), '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'pipe' });
  const commit = (text) => {
    writeFileSync(path.join(scratch, 'source', 'file.txt'), text);
    git('source', 'add', '.');
    git('source', 'commit', '-qm', text);
  };
  const pull = (folder) => update(pathToFileURL(path.join(scratch, folder) + path.sep), { log() {} });
  execFileSync('git', ['init', '-q', path.join(scratch, 'source')]);
  commit('one');
  execFileSync('git', ['clone', '-q', path.join(scratch, 'source'), path.join(scratch, 'clone')]);
  assert.equal(await pull('clone'), 'current');
  commit('two');
  assert.equal(await pull('clone'), 'updated');
  assert.equal(readFileSync(path.join(scratch, 'clone', 'file.txt'), 'utf8'), 'two');
  rmSync(path.join(scratch, 'source'), { recursive: true, force: true });
  assert.equal(await pull('clone'), 'failed');
  assert.equal(await pull('.'), 'not-git');
  const saved = process.env.PATH;
  process.env.PATH = '';
  assert.equal(await pull('clone'), 'failed');
  process.env.PATH = saved;
  rmSync(scratch, { recursive: true, force: true });
});

test('settings menu: max aircraft is checked, saved and applied; restart needs a service', async () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'shoresywatch-test-'));
  const root = pathToFileURL(scratch + path.sep);
  writeFileSync(path.join(scratch, 'config.json'), '\uFEFF{ "radiusMiles": 20 }');
  const config = { maxFlights: 5 };
  let exits = 0;
  const manual = createControls({ root, config, canRestart: false, exit: () => exits++, pull: async () => 'updated' });

  for (const value of [0, 51, 2.5, '7', undefined]) assert.equal(manual.setMaxFlights({ value })[0], 400, String(value));
  assert.equal(manual.setMaxFlights({ value: 7 })[0], 200);
  assert.equal(config.maxFlights, 7);
  assert.deepEqual(JSON.parse(readFileSync(path.join(scratch, 'config.json'), 'utf8')), { radiusMiles: 20, maxFlights: 7 });

  assert.equal(manual.restart()[0], 409);
  assert.equal((await manual.update())[1].restarting, undefined);

  const service = createControls({ root, config, canRestart: true, exit: () => exits++, pull: async () => 'current' });
  assert.equal((await service.update())[1].restarting, undefined);
  assert.equal(service.restart()[1].restarting, true);
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(exits, 1);
  rmSync(scratch, { recursive: true, force: true });
});

test('stats count each flight number once a day and keep airline-less flights apart', () => {
  const stats = new Stats(1000);
  const delta = { code: 'DAL', name: 'Delta Air Lines' };
  const flight = (hex, callsign, airline, typeName) => ({ hex, callsign, airline, typeName });
  const monday = new Date(2027, 0, 4, 12).getTime();
  // The callsign arrives after the aircraft, then drops out for a moment.
  stats.record([flight('a', null, null, 'A321')], monday);
  stats.record([flight('a', 'DAL1', delta, 'A321'), flight('b', null, null, 'Cessna 172')], monday);
  stats.record([flight('a', null, null, 'A321'), flight('a', 'DAL1', delta, 'A321')], monday);
  assert.deepEqual(stats.summary(), {
    since: 1000,
    airlines: [{ code: 'DAL', name: 'Delta Air Lines', count: 1 }],
    types: [{ name: 'A321', count: 1 }, { name: 'Cessna 172', count: 1 }],
    noAirline: 1,
  });
  stats.record([flight('a', 'DAL1', delta, 'A321')], monday + 24 * 3_600_000);
  assert.equal(stats.summary().airlines[0].count, 2);
  stats.record('cdefgh'.split('').map((hex) => flight(hex, `N${hex}`, null, `Type ${hex}`)), monday);
  assert.equal(stats.summary().types.length, 5);
});

test('the detailed map is downloaded once, saved, and fetched again when home moves', async () => {
  const corner = (lat, lon) => ({ lat, lon });
  const elements = [
    { type: 'way', tags: { natural: 'water' }, geometry: [corner(34, -118), corner(34.1, -118), corner(34.1, -118.1), corner(34, -118)] },
    { type: 'way', tags: { highway: 'motorway' }, geometry: [corner(34, -118), corner(34.2, -118)] },
    { type: 'node', tags: { place: 'town', name: 'Smalltown' }, lat: 34, lon: -118.3 },
  ];
  const asked = [];
  let answer = { elements };
  const server = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    asked.push(new URLSearchParams(body).get('data'));
    response.end(JSON.stringify(answer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'shoresywatch-test-'));
  mkdirSync(path.join(scratch, 'data'));
  const options = { url: `http://127.0.0.1:${server.address().port}/`, log() {} };
  const load = async (config) => {
    const local = new LocalMap(pathToFileURL(scratch + path.sep), { mapRadiusMiles: 15, mapDetail: true, ...config }, options);
    await local.load();
    return local;
  };
  const home = { lat: 33.963456, lon: -118.357891 };
  const first = await load({ home });
  assert.equal(first.layers.water.length, 1);
  assert.equal(first.layers.roads[0].kind, 'motorway');
  assert.doesNotMatch(asked[0], /963456|357891/);
  assert.equal((await load({ home })).layers.places[0].name, 'Smalltown');
  assert.equal(asked.length, 1);
  await load({ home: { lat: 40, lon: -100 } });
  assert.equal(asked.length, 2);
  await load({ home: { lat: null, lon: null } });
  await load({ home, mapDetail: false });
  assert.equal(asked.length, 2);
  // A partial answer is not kept.
  answer = { elements: [], remark: 'runtime error: Query timed out' };
  assert.equal((await load({ home })).layers, null);
  const drawn = mapAround(HOME, 15, ROOT, first.layers);
  assert.ok(drawn.water[0][0].length === 4 && !drawn.lines.some((line) => line.kind === 'coast'));
  server.close();
  server.closeAllConnections();
  rmSync(scratch, { recursive: true, force: true });
});

test('pieces of a shore join into one ring whichever way they run', () => {
  assert.deepEqual(stitch([[[0, 0], [0, 1]], [[1, 1], [0, 1]], [[1, 1], [0, 0]]]).map((ring) => ring.length), [4]);
});

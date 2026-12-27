// Rebuilds data/ from two public databases. The app never does this itself:
// it needs the internet only while this script runs.
//   npm run update-data
//   node scripts/build-data.js <standing-data folder> <aircraft.csv.gz>   (already downloaded)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const STANDING_DATA = 'https://codeload.github.com/vradarserver/standing-data/tar.gz/refs/heads/main';
const AIRCRAFT = 'https://raw.githubusercontent.com/wiedehopf/tar1090-db/csv/aircraft.csv.gz';
const OUT = new URL('../data/', import.meta.url);

/** Names the wall should use where the databases are vague, formal or missing. */
const TYPE_NAMES = {
  A19N: 'A319neo', A20N: 'A320neo', A21N: 'A321neo', A306: 'A300-600', A310: 'A310', A318: 'A318', A319: 'A319',
  A320: 'A320', A321: 'A321', A332: 'A330-200', A333: 'A330-300', A338: 'A330-800', A339: 'A330-900', A342: 'A340-200',
  A343: 'A340-300', A345: 'A340-500', A346: 'A340-600', A359: 'A350-900', A35K: 'A350-1000', A388: 'A380-800',
  BCS1: 'A220-100', BCS3: 'A220-300', B37M: '737 MAX 7', B38M: '737 MAX 8', B39M: '737 MAX 9', B3XM: '737 MAX 10',
  B733: '737-300', B734: '737-400', B735: '737-500', B736: '737-600', B737: '737-700', B738: '737-800', B739: '737-900',
  B744: '747-400', B748: '747-8', B752: '757-200', B753: '757-300', B762: '767-200', B763: '767-300', B764: '767-400',
  B772: '777-200', B77L: '777-200LR', B773: '777-300', B77W: '777-300ER', B778: '777-8', B779: '777-9',
  B788: '787-8', B789: '787-9', B78X: '787-10', B712: '717-200', MD11: 'MD-11', MD82: 'MD-82', MD83: 'MD-83',
  E135: 'ERJ-135', E145: 'ERJ-145', E170: 'E170', E75L: 'E175', E75S: 'E175', E190: 'E190', E195: 'E195',
  E290: 'E190-E2', E295: 'E195-E2', CRJ2: 'CRJ-200', CRJ7: 'CRJ-700', CRJ9: 'CRJ-900', CRJX: 'CRJ-1000',
  AT43: 'ATR 42', AT45: 'ATR 42', AT46: 'ATR 42', AT72: 'ATR 72', AT75: 'ATR 72', AT76: 'ATR 72',
  DH8A: 'Dash 8-100', DH8B: 'Dash 8-200', DH8C: 'Dash 8-300', DH8D: 'Dash 8-400', C172: 'Cessna 172',
  C152: 'Cessna 152', C182: 'Cessna 182', C208: 'Cessna Caravan', SR20: 'Cirrus SR20', SR22: 'Cirrus SR22',
  S22T: 'Cirrus SR22T', P28A: 'Piper Cherokee', PC12: 'Pilatus PC-12', R44: 'Robinson R44', R22: 'Robinson R22',
  B06: 'Bell 206', B407: 'Bell 407', EC35: 'Airbus H135', EC45: 'Airbus H145', AS50: 'Airbus H125',
};

async function download(url, file) {
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
}

/** Minimal CSV reader: quoted fields and doubled quotes, no embedded newlines. */
function csv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const parse = (line) => {
    const cells = [];
    for (const match of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) {
      cells.push(match[1] !== undefined ? match[1].replaceAll('""', '"') : match[2]);
    }
    return cells;
  };
  const header = parse(lines[0]);
  return lines.slice(1).map((line) => Object.fromEntries(parse(line).map((cell, i) => [header[i], cell])));
}

function table(root, name) {
  const files = fs.readdirSync(path.join(root, name, 'schema-01'), { recursive: true }).filter((f) => f.endsWith('.csv'));
  return files.flatMap((f) => csv(fs.readFileSync(path.join(root, name, 'schema-01', f), 'utf8')));
}

const clean = (text) => (text ?? '').replace(/[\t\r\n]+/g, ' ').trim();
const byteOrder = (a, b) => Buffer.compare(Buffer.from(a[0]), Buffer.from(b[0]));

function writeSorted(name, entries) {
  const unique = [...new Map(entries)].sort(byteOrder);
  const text = unique.map(([key, value]) => `${key}\t${value}\n`).join('');
  fs.writeFileSync(new URL(`${name}.tsv.gz`, OUT), zlib.gzipSync(text, { level: 9 }));
  console.log(`${name}: ${unique.length}`);
}

function writeJson(name, object) {
  fs.writeFileSync(new URL(`${name}.json`, OUT), JSON.stringify(object));
  console.log(`${name}: ${Object.keys(object).length}`);
}

let [standing, aircraftFile] = process.argv.slice(2);
let scratch = null;
if (!standing || !aircraftFile) {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'shoresywatch-'));
  const archive = path.join(scratch, 'standing.tar.gz');
  aircraftFile = path.join(scratch, 'aircraft.csv.gz');
  await download(STANDING_DATA, archive);
  await download(AIRCRAFT, aircraftFile);
  standing = path.join(scratch, 'standing');
  fs.mkdirSync(standing);
  execFileSync('tar', ['-xzf', archive, '-C', standing, '--strip-components=1']);
}

const aircraft = zlib.gunzipSync(fs.readFileSync(aircraftFile)).toString('utf8').split('\n').filter(Boolean)
  .map((line) => line.split(';'));
const routes = table(standing, 'routes');
if (aircraft.length < 100_000 || routes.length < 100_000) throw new Error('The downloads look incomplete; data/ was left alone.');

writeSorted('aircraft', aircraft.map(([hex, reg, type, , description, , owner]) =>
  [hex.toUpperCase(), [reg, type, description, owner].map(clean).join('\t')]));
writeSorted('routes', routes.filter((r) => r.AirportCodes?.includes('-')).map((r) => [r.Callsign, r.AirportCodes]));

const served = new Set(routes.flatMap((r) => (r.AirportCodes ?? '').split('-')));
writeJson('airports', Object.fromEntries(table(standing, 'airports').filter((a) => served.has(a.Code)).map((a) =>
  [a.Code, { code: a.IATA || a.Code, name: clean(a.Name), city: clean(a.Location), lat: +a.Latitude, lon: +a.Longitude }])));
writeJson('airlines', Object.fromEntries(table(standing, 'airlines').filter((a) => a.ICAO).map((a) =>
  [a.ICAO, { name: clean(a.Name), iata: a.IATA || null }])));

const counts = {};
for (const [, , type, , description] of aircraft) {
  if (!type || !description) continue;
  counts[type] ??= {};
  counts[type][description] = (counts[type][description] ?? 0) + 1;
}
const types = {};
for (const row of table(standing, 'model-type')) {
  if (row.IsActive === '1') types[row.ICAO] ??= clean(`${row.Manufacturer} ${row.Model}`);
}
for (const [type, names] of Object.entries(counts)) {
  const [common] = Object.entries(names).sort((a, b) => b[1] - a[1])[0];
  // Database names shout the maker: "CESSNA 172 Skyhawk".
  types[type] = clean(common).replace(/^[A-Z]{4,}\b/, (maker) => maker[0] + maker.slice(1).toLowerCase());
}
writeJson('types', { ...types, ...TYPE_NAMES });
if (scratch) fs.rmSync(scratch, { recursive: true });

import fs from 'node:fs';

const ALLOWED_UNITS = {
  altitude: ['ft', 'm'],
  speed: ['mph', 'kt', 'kmh'],
  distance: ['mi', 'km', 'nm'],
  verticalRate: ['fpm', 'mps'],
};

const SOURCES = ['adsbfi', 'fr24', 'ultrafeeder', 'feeder'];

function number(value, name, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`config.json: "${name}" must be a number from ${min} to ${max}.`);
  }
  return value;
}

export function maxFlights(value) {
  if (!Number.isInteger(value)) throw new Error('config.json: "maxFlights" must be a whole number.');
  return number(value, 'maxFlights', 1, 50);
}

/** Changes one setting in config.json and leaves the rest of the file's settings as they were. */
export function saveSetting(root, key, value) {
  const file = new URL('config.json', root);
  const user = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : {};
  // Written beside it and swapped in, so a power cut cannot leave half a file.
  const next = new URL('config.json.tmp', root);
  fs.writeFileSync(next, `${JSON.stringify({ ...user, [key]: value }, null, 2)}\n`);
  fs.renameSync(next, file);
}

/** Defaults come from config.example.json; config.json overrides them key by key. */
export function loadConfig(root) {
  const read = (file) => {
    // Some Windows editors start the file with an invisible byte-order mark.
    const text = fs.readFileSync(new URL(file, root), 'utf8').replace(/^\uFEFF/, '');
    try {
      return JSON.parse(text);
    } catch (err) {
      throw new Error(`${file} is not valid JSON: ${err.message}`);
    }
  };
  const defaults = read('config.example.json');
  const user = fs.existsSync(new URL('config.json', root)) ? read('config.json') : {};
  return validate({
    ...defaults,
    ...user,
    home: { ...defaults.home, ...user.home },
    units: { ...defaults.units, ...user.units },
    // The demo's traffic flies over its own pretend home, not yours.
    ...(process.env.SHORESYWATCH_DEMO && { home: { lat: null, lon: null } }),
    ...(process.env.SHORESYWATCH_PORT && { port: Number(process.env.SHORESYWATCH_PORT) }),
    // Naming a feeder address on the command line also selects the feeder.
    ...(process.env.SHORESYWATCH_FEEDER_URL && { source: 'feeder', feederUrl: process.env.SHORESYWATCH_FEEDER_URL }),
  });
}

export function validate(config) {
  number(config.port, 'port', 1, 65535);
  number(config.radiusMiles, 'radiusMiles', 0.1, 300);
  number(config.mapRadiusMiles, 'mapRadiusMiles', 1, 100);
  number(config.minAltitudeFt, 'minAltitudeFt', -2000, 100000);
  number(config.maxAltitudeFt, 'maxAltitudeFt', 0, 100000);
  maxFlights(config.maxFlights);
  number(config.secondsPerFlight, 'secondsPerFlight', 2, 600);
  number(config.secondsPerMap, 'secondsPerMap', 0, 600);
  number(config.pollSeconds, 'pollSeconds', 1, 60);
  if (typeof config.autoUpdate !== 'boolean') throw new Error('config.json: "autoUpdate" must be true or false.');
  if (typeof config.wallMap !== 'boolean') throw new Error('config.json: "wallMap" must be true or false.');
  if (typeof config.mapDetail !== 'boolean') throw new Error('config.json: "mapDetail" must be true or false.');
  if (!SOURCES.includes(config.source)) throw new Error(`config.json: "source" must be one of ${SOURCES.join(', ')}.`);
  const { lat, lon } = config.home;
  if ((lat === null) !== (lon === null)) throw new Error('config.json: set both "home.lat" and "home.lon", or neither.');
  if (lat !== null) {
    number(lat, 'home.lat', -90, 90);
    number(lon, 'home.lon', -180, 180);
  }
  for (const [key, allowed] of Object.entries(ALLOWED_UNITS)) {
    if (!allowed.includes(config.units[key])) {
      throw new Error(`config.json: "units.${key}" must be one of ${allowed.join(', ')}.`);
    }
  }
  return config;
}

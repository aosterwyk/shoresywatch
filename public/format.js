const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const ALTITUDE = { ft: 1, m: 0.3048 };
const SPEED = { kt: 1, mph: 1.15078, kmh: 1.852 };
const DISTANCE = { mi: 1, km: 1.609344, nm: 0.868976 };
const CLIMB = { fpm: 1, mps: 0.00508 };
const UNIT_LABEL = { kmh: 'km/h', mps: 'm/s' };

const AIRLINE_NAMES = { KAL: 'Korean', UPS: 'UPS', FDX: 'FedEx', JBU: 'JetBlue', BAW: 'British Airways' };

export const compass = (degrees) => COMPASS[Math.round(degrees / 45) % 8];
const short = (degrees) => compass(degrees).replace(/north|south/, (m) => m[0]).replace(/east|west/, (m) => m[0]).toUpperCase();

export function distance(flight, units) {
  const value = flight.distance * DISTANCE[units.distance];
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units.distance}`;
}

/** Altitude, speed, track and vertical rate, as [label, unit, value]. */
export function metrics(flight, units) {
  const show = (value, format) => (value === null ? '--' : format(value));
  const whole = (value) => Math.round(value).toLocaleString('en-US');
  const label = (unit) => UNIT_LABEL[unit] ?? unit;
  return [
    ['Alt', label(units.altitude), show(flight.altitude, (v) => whole(v * ALTITUDE[units.altitude]))],
    ['Spd', label(units.speed), show(flight.speed, (v) => whole(v * SPEED[units.speed]))],
    ['Trk', short(flight.track ?? 0), show(flight.track, (v) => String(Math.round(v) % 360).padStart(3, '0'))],
    ['Vr', label(units.verticalRate), show(flight.verticalRate, (v) => {
      const rate = v * CLIMB[units.verticalRate];
      const text = units.verticalRate === 'mps' ? Math.abs(rate).toFixed(1) : whole(Math.abs(rate));
      return (rate > 0 ? '+' : rate < 0 ? '-' : '') + text;
    })],
  ].map(([name, unit, value]) => [name, value === '--' ? '' : unit, value]);
}

export function airportName(airport) {
  return airport.name
    .replace(/\bInternational\b/, 'Intl')
    .replace(/\bRegional\b/, 'Rgnl')
    .replace(/\bMunicipal\b/, 'Muni')
    .replace(/\s*\bAirport\b/, '')
    .trim();
}

export function airlineName({ code, name }) {
  return AIRLINE_NAMES[code] ?? (name.replace(/ (Airlines|Air Lines)$/, '') || name);
}

/** The words for one flight: name, route and type beside the emblem, then two full-width lines. */
export function describe(flight, units) {
  const { airline, route, registration, callsign } = flight;
  const name = airline ? airlineName(airline) : registration ?? callsign ?? 'Unknown';
  const type = flight.typeName ?? 'Unknown type';
  const second = route ? `${route.from.code}-${route.to.code}`
    : airline ? callsign
    : flight.operator ?? (callsign !== name ? callsign : null) ?? '';
  const story = !route ? [`Look ${compass(flight.bearing)}`, `${distance(flight, units)} away`]
    : route.phase === 'arriving' ? ['Arriving from', airportName(route.from)]
    : route.phase === 'departing' ? ['Departing to', airportName(route.to)]
    : ['Flying to', airportName(route.to)];
  return { name, second, type, story };
}

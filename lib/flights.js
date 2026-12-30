import { angleBetween, bearing, miles } from './geo.js';

const STALE_SECONDS = 60;
const NEAR_AIRPORT_MILES = 60;
const COMPANY = /\b(LLC|INC|CORP|CORPORATION|CO|COMPANY|LTD|LP|AIR|AIRWAYS|AVIATION|FLIGHT|FLYING|UNIVERSITY|COUNTY|CITY|STATE|POLICE|SHERIFF|DEPT|DEPARTMENT|HOSPITAL|FORCE|NAVY|ARMY|GUARD|GOVERNMENT|SERVICES|HELICOPTERS)\b/i;

const finite = (value) => (Number.isFinite(value) ? value : null);

/**
 * Picks the leg of a route the aircraft is actually flying. Route data comes
 * from volunteers and callsigns get reused, so a leg that does not fit the
 * aircraft's position and heading is rejected: no route beats a wrong one.
 */
export function currentLeg(stops, aircraft) {
  let best = null;
  for (let i = 0; i < stops.length - 1; i++) {
    const [from, to] = [stops[i], stops[i + 1]];
    const flown = miles(from, aircraft);
    const left = miles(aircraft, to);
    const length = miles(from, to);
    const detour = flown + left - length;
    if (detour > Math.max(100, length * 0.2)) continue;

    const climbing = aircraft.verticalRate > 300;
    const descending = aircraft.verticalRate < -300;
    const cruising = flown > NEAR_AIRPORT_MILES && left > NEAR_AIRPORT_MILES;
    if (cruising && aircraft.track !== null && angleBetween(aircraft.track, bearing(aircraft, to)) > 90) continue;

    let score = detour;
    if (climbing && left < NEAR_AIRPORT_MILES && flown > left) score += 1000;
    if (descending && flown < NEAR_AIRPORT_MILES && left > flown) score += 1000;
    if (!best || score < best.score) best = { from, to, flown, left, score };
  }
  if (!best) return null;

  const { from, to, flown, left } = best;
  let phase = 'enroute';
  if (left < NEAR_AIRPORT_MILES && left <= flown) phase = 'arriving';
  else if (flown < NEAR_AIRPORT_MILES) phase = 'departing';
  return { from, to, phase };
}

/** Who and what an aircraft is, without working out where it is going. */
export function identify(raw, reference) {
  const callsign = (raw.flight ?? '').trim();
  const known = raw.hex.startsWith('~') ? {} : reference.aircraft(raw.hex);
  const registration = raw.r || known.registration || null;
  const type = raw.t || known.type || null;
  const owner = raw.ownOp || known.owner || null;
  const airlineCode = /^[A-Z]{3}\d/.test(callsign) ? callsign.slice(0, 3) : null;
  const airline = airlineCode && reference.airline(airlineCode);
  return {
    hex: raw.hex,
    callsign: callsign || null,
    registration,
    type,
    typeName: reference.typeName(type) ?? (raw.desc || known.description || type),
    // Owner registers list private people too; only organisations belong on a wall.
    operator: owner && COMPANY.test(owner) ? owner : null,
    airline: airline ? { code: airlineCode, iata: airline.iata, name: airline.name } : null,
    category: raw.category ?? null,
  };
}

function describe(raw, position, reference) {
  const flight = {
    ...identify(raw, reference),
    altitude: finite(raw.alt_baro) ?? finite(raw.alt_geom),
    speed: finite(raw.gs),
    track: finite(raw.track),
    verticalRate: finite(raw.baro_rate) ?? finite(raw.geom_rate),
    ...position,
  };
  const stops = flight.callsign && reference.route(flight.callsign);
  flight.route = stops ? currentLeg(stops, flight) : null;
  return flight;
}

/** The aircraft inside the configured circle and altitude band. */
export function within(aircraft, home, config) {
  const inRange = [];
  for (const raw of aircraft) {
    if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lon) || typeof raw.hex !== 'string') continue;
    if (raw.alt_baro === 'ground' || (raw.seen_pos ?? 0) > STALE_SECONDS) continue;
    const altitude = finite(raw.alt_baro) ?? finite(raw.alt_geom);
    if (altitude !== null && (altitude < config.minAltitudeFt || altitude > config.maxAltitudeFt)) continue;
    const position = { lat: raw.lat, lon: raw.lon };
    const distance = miles(home, position);
    if (distance <= config.radiusMiles) inRange.push({ raw, position, distance });
  }
  return inRange;
}

/** The nearest of those, with everything there is to say about each. */
export function flightsOverhead(aircraft, home, config, reference) {
  const inRange = within(aircraft, home, config).sort((a, b) => a.distance - b.distance);
  return {
    total: inRange.length,
    flights: inRange.slice(0, config.maxFlights).map(({ raw, position, distance }) => ({
      ...describe(raw, position, reference),
      distance,
      bearing: bearing(home, position),
    })),
  };
}

const TOP = 5;

const localDay = (time) => new Date(time).toDateString();

function adjust(counts, key, by, label) {
  if (!key) return;
  const entry = counts.get(key) ?? { ...label, count: 0 };
  entry.count += by;
  if (entry.count > 0) counts.set(key, entry);
  else counts.delete(key);
}

const top = (counts) => [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, TOP);

/**
 * Airlines and aircraft types seen since the app started, held in memory only.
 * A flight number counts once a day, however often it comes past.
 */
export class Stats {
  #airlines = new Map();
  #types = new Map();
  #noAirline = 0;
  #day = null;
  #today = new Map();
  #named = new Set();

  constructor(now = Date.now()) {
    this.since = now;
  }

  /** Takes every aircraft in range, as { hex, callsign, airline, typeName }. */
  record(flights, now = Date.now()) {
    const day = localDay(now);
    if (day !== this.#day) {
      this.#day = day;
      this.#today.clear();
      this.#named.clear();
    }
    for (const { hex, callsign, airline, typeName } of flights) {
      // Callsigns often arrive a little after the aircraft does.
      if (callsign) {
        this.#named.add(hex);
        this.#forget(`#${hex}`);
      } else if (this.#named.has(hex)) continue;
      const key = callsign ?? `#${hex}`;
      const before = this.#today.get(key);
      const after = { airline: airline ?? before?.airline ?? null, type: typeName ?? before?.type ?? null };
      if (before) this.#count(before, -1);
      this.#count(after, 1);
      this.#today.set(key, after);
    }
  }

  summary() {
    return { since: this.since, airlines: top(this.#airlines), types: top(this.#types), noAirline: this.#noAirline };
  }

  #count({ airline, type }, by) {
    if (airline) adjust(this.#airlines, airline.code, by, { code: airline.code, name: airline.name });
    else this.#noAirline += by;
    adjust(this.#types, type, by, { name: type });
  }

  #forget(key) {
    const entry = this.#today.get(key);
    if (!entry) return;
    this.#count(entry, -1);
    this.#today.delete(key);
  }
}

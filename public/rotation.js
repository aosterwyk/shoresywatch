export const MAP = 'map';

/**
 * Decides what is on screen: each aircraft in turn, and the map as one more
 * stop on the way round. Whatever has waited longest goes next, so a new
 * arrival is always next.
 */
export class Rotation {
  current = null;
  #since = 0;
  #lastShown = new Map();

  next(now, hexes, { secondsPerFlight, secondsPerMap }) {
    const stops = secondsPerMap > 0 && hexes.length ? [...hexes, MAP] : hexes;
    const seconds = this.current === MAP ? secondsPerMap : secondsPerFlight;
    if (!stops.includes(this.current) || now - this.#since >= seconds * 1000) {
      const waited = (stop) => this.#lastShown.get(stop) ?? (stop === MAP ? 0 : -1);
      this.current = stops.reduce((best, stop) => (best === null || waited(stop) < waited(best) ? stop : best), null);
      this.#since = now;
    }
    if (this.current !== null) this.#lastShown.set(this.current, now);
    for (const stop of this.#lastShown.keys()) if (stop !== MAP && !stops.includes(stop)) this.#lastShown.delete(stop);
    return this.current;
  }
}

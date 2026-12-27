const BASE = 'https://opendata.adsb.fi/api/v3';
/** adsb.fi allows one request a second; a wall display does not need to come near that. */
export const MIN_POLL_SECONDS = 5;

/**
 * Public live data from adsb.fi (personal, non-commercial use; credit required),
 * with the same poll() and location shape as Feeder.
 */
export class AdsbFi {
  constructor({ home, radiusMiles }, base = BASE) {
    this.location = home.lat === null ? null : { lat: home.lat, lon: home.lon };
    if (!this.location) return;
    // Send only a rounded position (within about half a mile), and ask for a
    // slightly wider circle to make up for it. Exact distances are worked out here.
    const [lat, lon] = [home.lat, home.lon].map((value) => value.toFixed(2));
    const nauticalMiles = Math.min(250, Math.ceil(radiusMiles * 0.868976) + 1);
    this.url = `${base}/lat/${lat}/lon/${lon}/dist/${nauticalMiles}`;
  }

  async poll() {
    if (!this.url) return [];
    let response;
    try {
      response = await fetch(this.url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    } catch (err) {
      throw new Error(`Could not reach adsb.fi (${err.cause?.code ?? err.message})`);
    }
    if (!response.ok) throw new Error(`adsb.fi answered ${response.status}`);
    const data = await response.json();
    const aircraft = data?.ac ?? data?.aircraft;
    if (!Array.isArray(aircraft)) throw new Error('adsb.fi sent no aircraft list');
    return aircraft;
  }
}

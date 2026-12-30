# Shoresy Watch

An LED-style display of the aircraft overhead, fed by your own ADS-B receiver.
It runs on Node.js 18.17 or newer and has no npm dependencies.

## Where live flights come from

Set `source` in `config.json`, then restart.

| `source` | Live data | Needs |
| --- | --- | --- |
| `adsbfi` (default) | [adsb.fi](https://adsb.fi) public data, over the internet | `home` set to your latitude and longitude |
| `fr24` | The FlightRadar24 feeder's BaseStation feed, port 30003 | `home` set, and that feed enabled in FR24 setup |
| `ultrafeeder` | An ultrafeeder container's map data, port 8080 | A running ultrafeeder |
| `feeder` | Any other feeder with a map, such as the ADSBexchange image | A working feeder |

`fr24`, `ultrafeeder` and `feeder` keep everything on your network. If Shoresy Watch runs on another
computer, put the Pi's address in `fr24Address` or `ultrafeederUrl`.

adsb.fi is free with no key, for personal, non-commercial use, with credit
([terms](https://github.com/adsbfi/opendata)). Your position, rounded to two decimals, is part of each request.
It is asked at most every 5 seconds.

## Try it without a feeder

```
npm run demo
```

Then open http://localhost:8787.

## Run it

```
cp config.example.json config.json
```

```
npm start
```

| Address | Shows |
| --- | --- |
| `http://<pi address>:8787/` | The monitor view on a computer, the list view on a phone or tablet |
| `http://<pi address>:8787/wall` | Always the monitor view. Double-click for full screen |
| `http://<pi address>:8787/mobile` | Always the list view. Tap an aircraft to keep it on the panel |

There is no login, so keep the port inside your home network.

## Settings menu

The phone and tablet view has a **Settings** button:

| Item | Does |
| --- | --- |
| Max aircraft shown | Changes `maxFlights` at once and saves it in `config.json` |
| Check for updates | Runs `git pull`, and restarts the app if anything changed. Works even with `"autoUpdate": false` |
| Restart app | Restarts the app, not the computer |
| Version | The version number and the commit that is running |

Restarting works when the app runs as the systemd service below. Anywhere else, restart it by hand.
Anyone on your network can use this menu.

## Settings (`config.json`, restart after a change)

| Setting | Meaning |
| --- | --- |
| `source` | `adsbfi`, `fr24`, `ultrafeeder` or `feeder`, see above |
| `fr24Address` | Where the FR24 feeder is, as `host:port` |
| `ultrafeederUrl` | Where ultrafeeder's map is |
| `feederUrl` | Your feeder, such as `http://192.168.1.50:8080`. Empty means look in the usual places on this machine, then `adsb-feeder.local` |
| `home` | Your latitude and longitude. Required for `adsbfi` and `fr24`. With `feeder`, `null` means use the location the feeder publishes |
| `radiusMiles` | How far out counts as overhead |
| `mapRadiusMiles` | The map's zoom: how far from home its outer ring is. Aircraft beyond the screen are not drawn |
| `minAltitudeFt`, `maxAltitudeFt` | Ignore aircraft outside this band |
| `maxFlights` | How many of the nearest aircraft are shown, on the monitor, phones, tablets and the map |
| `secondsPerFlight` | How long each aircraft stays up |
| `mapDetail` | Download the detailed map around `home`, see Map |
| `wallMap` | `true` shows the map on the monitor view too. Off by default; phones and tablets always have it |
| `secondsPerMap` | With `wallMap` on, how long the monitor shows the map after going round the aircraft |
| `units` | `altitude`: ft, m. `speed`: mph, kt, kmh. `distance`: mi, km, nm. `verticalRate`: fpm, mps |

## Run it on Windows

Install Node.js LTS from [nodejs.org](https://nodejs.org), then use Command Prompt in this folder:

```
copy config.example.json config.json
```

```
notepad config.json
```

```
npm start
```

Allow Node.js on private networks if Windows Firewall asks, so tablets and phones can connect.

## Start it with the Pi

Install Node.js 18.17 or newer, copy this folder to `/opt/shoresywatch`, then:

```
sudo cp /opt/shoresywatch/deploy/shoresywatch.service /etc/systemd/system/
```

```
sudo systemctl enable --now shoresywatch
```

To start full screen on a monitor attached to the Pi (Raspberry Pi OS without a desktop), after the service is running:

```
sudo bash /opt/shoresywatch/deploy/install-kiosk.sh
```

```
sudo reboot
```

It logs your account in on the attached screen at boot, so use it only on a Pi you are happy to leave signed in.

## Auto-update

Each time the app starts it runs `git pull` in its folder, then starts. If that fails (no internet,
no git, or a copy unpacked from a download) it starts with the files it has. Set `"autoUpdate": false`
to stop it. Whatever is pushed to that repository runs on your machine.

On the Pi the folder must belong to the account named by `User=` in the service file, and git must be
able to pull without asking for a password.

## Map

A street map with range rings, water, parks and forests, roads, airfields and runways, town names,
borders, and each aircraft with its recent path. Its zoom is `mapRadiusMiles`, separate from `radiusMiles`.
The sea itself is not filled in, only its shoreline. On a phone or tablet, choose
**Panel** or **Map** at the top. With `"wallMap": true`, the monitor also visits it once each time round the aircraft.

The detail around home comes from OpenStreetMap. It is downloaded from
[Overpass](https://overpass-api.de) when the app starts, if `home` is set and there is no saved copy for
that location and zoom. Your position, rounded to two decimals, is part of the request. The copy is
saved as `data/local-map.json.gz`, which git ignores. Until it arrives, or if `home` is not set, the map
shows a plain dark map of coastlines and borders. Set `"mapDetail": false` to never download it.

## Stats

The **Stats** tab of the phone and tablet view lists the five airlines and aircraft types seen most
within your radius since the app started, counting each flight number once a day. Flights with no
airline are totalled separately. They are kept in memory, so restarting the app starts them again.

## Brody Watch

One day a month, and occasionally two, the name becomes Brody Watch with a tennis ball.
Add `?brody` to the address to see it, such as `http://localhost:8787/wall?brody`.

## Where the information comes from

- **Live from adsb.fi or your feeder:** position, altitude, speed, track, vertical rate, callsign.
- **Bundled in `data/`:** 651,000 aircraft, 633,000 callsign routes, airlines and airports.

Routes are matched by callsign from a volunteer database, not from flight plans. A route that does
not fit the aircraft's position and heading is hidden, and the panel says where to look instead.
Newly scheduled flights and most private aircraft have no route.

To refresh the bundled data:

```
npm run update-data
```

Airlines are drawn as a tail fin in the airline's color. To use a real logo, see `public/logos/README.txt`.

## Data credits

- Map lines: [Natural Earth](https://www.naturalearthdata.com) (public domain)
- Map detail: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL)

- Routes, airlines, airports, type names: [vradarserver/standing-data](https://github.com/vradarserver/standing-data) (CC0)
- Aircraft: [wiedehopf/tar1090-db](https://github.com/wiedehopf/tar1090-db), from the [Mictronics database](https://www.mictronics.de/aircraft-database/)

# Skyward Courier: Ember Isles

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/doilpok/skyward-courier-ember-isles/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/doilpok/skyward-courier-ember-isles/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A golden-hour flight game over a procedural archipelago. You are the Ember Isles'
courier pilot, flying the cream-and-ember **Emberwing** on the last run of the day:
thread five sky-rings between the islands, drop a parcel over the harbour town,
photograph the Lantern Point lighthouse, and land back on the Emberholm strip
before the fuel — or the light — runs out.

Built for the make.fun bounty [Make the best flight game](https://make.fun/bounty/best-flight-game-20261219-1200).

## The flight

- **Two cameras** — a chase view with the whole aircraft in frame, and a cockpit
  with a working six-pack: airspeed, artificial horizon, altimeter, compass card,
  vertical speed and fuel, warning lamps, throttle quadrant and yoke (press `C`).
- **A real little flight model** — throttle sets energy, pitch trades speed for
  height, bank turns the nose, slow flight stalls, flaps and gear add drag,
  and the tank empties if you firewall it everywhere. Gliding home on fumes is
  a genuine option; the sea is not.
- **A world worth looking at** — ten procedural islands with pine forests, snow
  caps, a lit harbour town, a sweeping lighthouse beam, drifting cloud decks,
  a marked runway with edge lights, approach ladder and PAPI glidepath lights,
  all under an ember sunset. Your shadow tells you how high you really are.
- **A scored courier run** — rings, parcel drop and photo pass earn points;
  fuel remaining, airframe condition and punctuality decide the final grade,
  from D "Lucky to be home" to S "Skyward Legend".
- **Synthesised sound** — radial engine, wind, ring chimes, parcel thump and a
  landing fanfare, all WebAudio. No audio files, no network requests.

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` · `S` / `↓` | Climb · descend |
| `A` `D` / `←` `→` | Bank and turn |
| Mouse position | Gentle steering (offset from centre) |
| `Shift` / `Ctrl` · mouse wheel | Throttle up / down · trim |
| `Space` | Air-brake |
| `X` | Drop the harbour parcel |
| `F` · `G` | Flaps · landing gear |
| `C` | Chase / cockpit camera |
| `P` · `M` · `R` | Pause · mute · restart run |
| `Enter` / click | Start, resume, fly again |

Landing discipline matters: gear down, flaps out, aligned with the strip,
sink under control. Come in crooked, fast or gear-up and the airframe keeps
the receipt.

## Run it

Open `game/index.html` in a desktop browser — it is plain static files with no
build step and no external references. Or serve the folder:

```sh
npx serve game        # any static server works
```

The entry program copies `game/` and `screenshots/` to the output directory and
writes the judge's `dossier.json`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Deterministic screenshot scenes are built in: `game/index.html?shot=1` (chase +
ring), `?shot=2` (cockpit), `?shot=3` (final approach), `?shot=4` (debrief).

## Source layout

- `game/src/world.js` — procedural islands, terrain height/colour, runway, scatter
- `game/src/aircraft.js` — the Emberwing flight model
- `game/src/missions.js` — the four-leg courier run and grading
- `game/src/render.js` — perspective terrain renderer, aircraft, cockpit panel
- `game/src/hud.js` — compass ribbon, tapes, minimap, menus
- `game/src/input.js` — keyboard and mouse controls
- `game/src/audio.js` — synthesised engine, wind and effects
- `game/src/main.js` — state machine, landing judgement, screenshot scenes
- `main.ts` — entry program that assembles the submission dossier
- `vendor/makefun-game.ts` — vendored make.fun dossier library (unmodified)

## Licence

MIT — see [LICENSE](LICENSE).

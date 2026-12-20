# Aldermere Skies

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/js2005happy/aldermere-skies/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/js2005happy/aldermere-skies/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

A golden-hour flight game over the Aldermere river valley, built for
make.fun's best flight game bounty. You fly the little **Kestrel** monoplane
through chains of glowing gates above the river, pine woods and hamlets,
then bring her home to the meadow strip — fuel, hull and the landing all
count toward the score.

## How it plays

- **Three sorties**: Gate Run (eight gates down the river), Canyon Slalom
  (low gates in a crosswind), Dusk Landing (six gates, half a tank, last light).
- **Energy matters**: climbing bleeds speed, diving gains it, turns come
  from bank, and the wing stalls below 47 knots. Overspeed shakes the
  airframe; clipping a gate frame bends it.
- **Two views**: chase (aircraft in frame, nav lights lit) and cockpit
  (lit gauges, artificial horizon). The HUD carries altitude and speed
  tapes, a compass ribbon with digital heading, fuel/hull/throttle bars,
  gate pips and a bearing arrow.
- **Sound is synthesized** — prop putter that follows the throttle, wind
  that rises with airspeed, gate chimes, stall buzz, touchdown thumps.
  No audio files, no image assets, no libraries: the valley is a seeded
  heightfield projected in canvas 2D.

## Controls

| Input | Does |
| --- | --- |
| Arrows / WASD | pitch and roll |
| Shift / Ctrl (or R / F, mouse wheel) | throttle |
| Hold mouse, drag | lean the stick |
| C | chase / cockpit view |
| P | pause |
| M | mute |
| I | invert pitch |
| 1 / 2 / 3 | pick a sortie on the title screen |

## Run it

Serve `game/` with any static server and open it in a desktop browser:

```sh
python3 -m http.server -d game 8080   # then http://localhost:8080
```

`main.ts` (Node 22) is the make.fun entry program: it copies `game/` and
`screenshots/` to `/output` and writes the judge's `dossier.json` with the
vendored `vendor/makefun-game.ts`.

## Layout

- `game/src/config.js` — world size, palette, flight envelope
- `game/src/world.js` — the seeded valley: heightfield, river, strip, woods, hamlets
- `game/src/plane.js` — flight model: energy, bank turns, stall, fuel, hull
- `game/src/missions.js` — the three sorties and scoring
- `game/src/render.js` — software-projected terrain, aircraft, cockpit, gates
- `game/src/hud.js` — compass ribbon, tapes, bars, warnings
- `game/src/input.js` — keyboard and pointer
- `game/src/audio.js` — synthesized engine, wind and effects
- `game/src/main.js` — game flow, gate threading, landings, screens

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>

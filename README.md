# Student i Linköping

A third-person 3D browser game set in the real city of Linköping, Sweden.

This is **lab 2 from TDDE10**, a Java course at Linköping University, turned into a 3D game. The lab was a text adventure: you typed commands like `north`, `buy Beer` and `wear Cap` to move between a few student spots, and a guard decided whether you were sober enough to get in. This version keeps that game and its rules, but you walk and bike through the actual city instead of typing directions.

## Play

**[Play in your browser](https://student.marcuslindholm.com/)**

It runs in Chrome, Edge, Firefox or Safari on a computer, and needs WebGL 2 and a mouse and keyboard. To play offline, download `index.html` and open it. It is one self-contained file, so there is nothing to install.

The goal: visit all five student spots in one night and collect a patch for your overall at each one.

## Controls

| Key | Action |
| --- | --- |
| W A S D + mouse | Walk, or pedal, brake and steer |
| Shift | Run / sprint |
| Space | Jump / hard brake |
| F | Get on or off the bike |
| E | Enter, talk, order, take |
| 1–5 | Drink or wear what you carry |
| G | Dance, press again for the next move, walk to stop |
| M | City map: click a place to teleport or set a route |
| B, L | Bell, bike light |
| R | Fetch the bike when it is far away |
| Esc | Pause, graphics quality, rain or snow, camera, motion blur |

In the hidden car: W is full throttle and S the brake, arrow up and down shift gear (R, N, 1 to 6), Shift is the clutch and Space is the handbrake. L steps through lights off, parking lights and low beam, H is high beam (or a flash), Z and X indicate left and right, V is the hazard lights and T moves the sunroof: closed, tilted, open. The pause menu has an automatic gearbox.

## From the lab to 3D

| In the Java lab | In this game |
| --- | --- |
| `Location`, `OutdoorsArea`, `Room` | The streets of Linköping and four interiors: Kårallen, Ryds Herrgård, Kårhuset Kollektivet and Ågatan bar (plus Flamman, which the lab did not have) |
| `north`, `south`, `east`, `west` | Walking, biking, or teleporting from the map |
| `Player` with 500 kr and a drink counter | The same starting money and counter; drinking makes the camera and the bike wobble |
| `Item`, `Drink`, `WearableItem` | Beer 39 kr, GT 69 kr, Shot 89 kr, plus a cap and sunglasses to find |
| `Guard.doorCheck` | The same formula: you are refused when `units * random > 3` |
| `Guard.argument` | The same outcomes: carrying drinks gets you refused, wearing something fashionable gets you in |
| `Person` and `Guard` lines | The original Swedish dialogue |
| Random weather outdoors | Rain or clear skies, with wet streets |

New here: [Flamman](https://www.flamman.org), the student-run basement pub and nightclub on Västanågatan, with its own guard and cheaper bar. Also the patches, the bike, traffic and other students, day turning to night, dancing, and slowly sobering up. Wearing items also works now, which it never did in the lab because of a bug.

The Java source is not included in this repo.

## How it is built

Plain JavaScript and [three.js](https://threejs.org). The models, textures, animations and sound are generated in code, except for the hidden car, which is a downloaded model.

- `src/terrain.js`, `src/tunnels.js`, `src/buildings.js`, `src/campus.js`: the city, from map data. Every mapped bridge is built, streams are cut into the ground and run beneath them, and streets that pass through a building get an archway
- `src/interiors.js`, `src/venue.js`: the five rooms and their entrances
- `src/player.js`, `src/bike.js`, `src/human.js`: movement, bike physics and character animation
- `src/chassis.js`, `src/drive.js`, `src/c30.js`, `src/lamps.js`, `src/gauge.js`: the car: engine, clutch, gearbox, differential and tyres; driving it; its model; its bulbs, headlight beams and sunroof; its rev counter
- `src/game.js`: the rules carried over from the lab
- `src/post.js`, `src/shadows.js`, `src/clouds.js`, `src/water.js`, `src/fx.js`, `src/gfx.js`: the look: ambient occlusion, bloom, motion blur and tone mapping, cascaded shadows, volumetric clouds, reflections, particles, shared shader code
- `src/quality.js`: the four quality levels with their hard budgets, the hardware check that picks one, and the governor that keeps the frame rate up
- `src/cull.js`, `src/occl.js`, `src/stream.js`, `src/lod.js`: batching, frustum and occlusion culling, instancing, and simpler models further away

### Performance

The game measures the graphics card and processor at start and picks Lite, Fast, Balanced or Ultra. You can override it in the pause menu. While you play it lowers the resolution, and if that is not enough the amount of detail, before it lets the frame rate drop. To check the budgets, open `dev.html#dev`, start the game and run `__g.budget()` in the console: it lists anything over the limits in `src/quality.js`.

```bash
npm install
npm run dev      # http://localhost:8123/dev.html
npm run build    # writes the self-contained index.html
node tools/test-drive.mjs   # times the car: 0-100, top speed, braking, wheelspin, stability at speed
```

To check that the streets can be driven, open `dev.html#dev`, start the game, load `tools/check-roads.js` in the console and run `checkRoads()`. It follows every road with a probe as wide as a car and lists walls, steps, trees and water in the way.

To rebuild the map, run `node tools/bake.mjs osm.json demdir` with an Overpass `out body geom` export and a folder of zoom 15 Mapterhorn tiles unpacked with `dwebp -ppm` (named `15_x_y.ppm`).

To repack the car, run `node tools/c30.mjs "Volvo C30 R-Design.fbx" textures/` with the files from the model credited below. It writes `dist/c30-data.js`.

The game was built with [Claude Code](https://claude.com/claude-code).

## Accuracy and credits

- Streets, buildings, trees, doors and shop names: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the ODbL. This covers `dist/map-data.js` and the copy inside `index.html`.
- Elevation: © [Lantmäteriet](https://www.lantmateriet.se), Markhöjdmodell Nedladdning (CC BY 4.0), via [Mapterhorn](https://mapterhorn.com). Resampled to 2 m; the road surface above underpasses is rebuilt from the ground on either side.
- The Campus Valla facades and the interiors are modelled by hand with public photos as reference. No photos are included. Flamman and Kårallen follow a regular's sketched floor plans; other room layouts, and all sizes, are estimates. Most facades outside campus are generated.
- The car is based on [Volvo C30 R-Design](https://sketchfab.com/3d-models/volvo-c30-r-design-5fb13d2daeb5480e8be44e475e2acf59) by Gerda (koelkastasbers) on Sketchfab, simplified and refinished.
- This is a hobby project. It is not affiliated with Linköping University or any of the venues, and the people in it are fictional.

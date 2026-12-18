# OPENWORLD — Vice Bay

An open-world crime-action sandbox for Android (and any modern browser), set in **Vice Bay**, a fictional
Florida-style coastal city. Built with **three.js (WebGL 2)** and packaged as an Android app with a
fullscreen WebView. Everything — city, cars, people, sound and music — is generated procedurally in code,
so the whole game ships in a ~3 MB APK and runs fully offline.

> **Honest scope note.** This is a solo, code-generated project, not a AAA studio production. It aims for
> the *feel* of a modern open-world game (golden-hour skylines, neon nights, wet reflective streets, living
> traffic) within what a phone browser engine can do. It does not use any real car brands or logos, scanned
> assets or licensed music. All vehicle and business names are fictional.

## Download & install

* **APK (Android 7.0+, needs OpenGL ES 3 / WebGL 2):** open the repo's **Releases → latest** page on your
  phone and download `OPENWORLD-ViceBay-debug.apk`. Tap it and allow *Install unknown apps* for your
  browser or file manager when Android asks.
  Every push to `main` rebuilds it. The APK is also attached to each run under **Actions → Build Android
  APK + Web → Artifacts** (that copy arrives zipped).
* **Play in a browser:** after GitHub Pages is switched on (Settings → Pages → Source: **GitHub Actions**),
  the game is at `https://<owner>.github.io/<repo>/`. Locally, run `python3 -m http.server -d web 8080` and
  open http://localhost:8080.

## What's in the game

| Area | Implemented |
|---|---|
| **World** | ~1.8 × 1.8 km city grid (18×18 blocks) + countryside, mountains, beach, ocean, an island reached by a cable-stayed bridge, an airport, docks. Nine districts with their own look: Downtown glass towers, Midtown, Ocean Drive art-deco hotels with neon, Little Havana Heights brick walk-ups, Palm Grove suburbs, Vista Hills mansions with pools, Port Vice docks with containers and gantry cranes, Bayfront Park, Central Plaza fountain, a construction site with tower crane. |
| **Graphics** | PBR materials, ACES tone mapping, sun shadows, physically based sky with clouds, image-based reflections baked from the sky, procedural window facades that reflect the sky by day and light up at night, street-lamp light pools, neon signs and billboards, bloom at night, colour grading, vignette, speed blur, FXAA, film grain. Low / Medium / High / Ultra presets with auto-detection. |
| **Weather & time** | 24-minute day/night cycle, sunrise over the ocean, sunset over the hills, stars and moon. Clear, overcast, rain, thunderstorms with lightning and thunder, fog. Rain makes roads darker and glossy, forms puddles with ripples, reduces grip, and pedestrians open umbrellas. |
| **Vegetation** | GPU grass (tens of thousands of blade clumps) that sways in gusts and **parts around you and your car**, palms with alpha fronds, leafy trees, conifer forests, bushes that move when touched. All sway with the wind. |
| **Vehicles** | **39 vehicles**: 33 cars (hypercars, supercars, sports, muscle, luxury, sedans, hatch, wagon, taxi, SUVs, off-roader, pickups, van, minivan, police cruiser + SUV, ambulance), **4 motorcycles** (sport, cruiser, dirt, scooter), **2 boats** (speedboat, jet ski). Bodies are lofted from real-world side profiles with wheel arches, shoulder lines, glass with A/B/C pillars, multi-spoke wheels with brake discs and calipers, working head/brake/reverse lights and indicators, mirrors, wings, light bars, interiors with seats, dash and a turning steering wheel. |
| **Driving** | Tyre slip-angle model with friction circle, weight transfer, torque curves, automatic gearbox, aero drag tuned so each car reaches its listed top speed, FWD/RWD/AWD traction, handbrake drifts, wet and off-road grip, suspension pitch/roll, motorcycle lean, ballistic jumps off ramps and the bridge, **real-time body deformation on impact**, smoke, fire and explosions. Chase, far and cockpit cameras with free look. |
| **People** | Skinned characters with faces, hair styles, clothing, glasses, beards, backpacks. Walkers, joggers, people on phones, dog walkers (with dogs), bench sitters, beachgoers, park strollers. They cross at crosswalks, dodge your car, flee gunfire, get knocked down and get back up (no gore). Seagulls over the beach. |
| **Traffic** | Lane-following AI on the full road grid, traffic lights at every intersection, smooth turns, following distance, personalities, honking, parked cars you can steal, wrecks become physical when hit. |
| **Crime & police** | 5-star wanted level, carjacking, police dispatch with sirens, chase AI that follows roads, ramming, officers on foot who arrest (1★) or shoot (2★+), line-of-sight evasion with a search timer, BUSTED / WASTED respawns with fees. Fictional sidearm with touch-friendly auto-aim. |
| **Missions** | 6 story missions (tutorial, a supercar heist, a rooftop pickup via elevator, a 3-star getaway, a speedboat race around the island, a bank-vault finale). |
| **Activities** | 3 street-race time trials, 5 stunt-jump ramps, 40 hidden packages (many on rooftops reached by fire-escape ladders, the crane, helipads, the island), taxi fares, car export at the docks, fishing at the pier, gym, nightclub, cinema, photo mode. |
| **Shops & economy** | Walk-in interiors: gas station, 24/7 store, burger diner, **Vice Motors dealership** (buy any of the 37 civilian vehicles), **Bay Customs** (repair, 12 resprays, engine/brakes/tyres upgrades), Threads clothing, Fade barber, Iron Gym. Five purchasable properties (respawn, save, sleep). Garage delivery from the phone. |
| **Climbing & buildings** | 170+ fire-escape ladders to rooftops, a climbable construction tower with stairs, a tower crane to climb, elevators in three skyscrapers to helipad rooftops, vaulting onto ledges and props. |
| **Audio** | Fully synthesized: engine notes tuned per car (cylinder count, rev range, V8 lope, diesel, electric whine), gear shifts, tyre squeal, wind, rain, thunder, city and ocean ambience, sirens, horns, gunfire, impacts, glass, footsteps, plus two procedural radio stations (synthwave and house). |
| **UI** | Main menu, HUD, rotating minimap with GPS route (A* over the road grid), full map with tap-to-set waypoint, pause menu, mission list, stats, settings, save/load (auto-save), phone apps (garage, weather, time, photo mode, radio). |
| **Controls** | Touch: virtual stick, drag-to-look, context buttons for on-foot and driving, three steering modes (stick / buttons / tilt). **Every button can be moved and resized** (Settings → Edit touch layout). Keyboard + mouse and gamepad also supported. |

### Not included / simplified (being upfront)
* No real car brands, logos or licensed music; no hand-modelled or scanned assets.
* Interiors exist for the shops listed above, the construction tower and rooftops — not for every building.
* Fire trucks and helicopters are not in yet; emergency response is police + ambulance.
* Characters are stylized procedural models (faces, hair and clothing are simple), not photoreal humans.
* Grass/trees/AI are tuned for mid-range phones; on very old devices use **Low** quality.

## Controls

| Action | Touch | Keyboard / mouse |
|---|---|---|
| Move / steer | Left stick (or ◀ ▶ / tilt) | WASD / arrows |
| Look | Drag on the right half | Mouse (click to lock) |
| Sprint / jump / climb | RUN / JUMP (at a ladder) | Shift / Space |
| Enter / exit vehicle | CAR | F |
| Use / shop / start mission | USE | E |
| Shoot | FIRE | Left mouse / Q |
| Gas / brake-reverse / handbrake | GAS / BRK / HB | W / S / Space |
| Camera | CAM | C |
| Horn / radio / lights | HORN | H / R / L |
| Map / phone / pause | MAP / ☎ / ❚❚ | M / Tab / Esc |

## Project layout

```
web/                     the game (static files, no build step)
  index.html, css/
  js/core.js             shared state, math, noise
  js/engine.js           renderer, sky, reflections, post-processing, quality presets
  js/world.js            city layout, districts, terrain/height, collision, road shader
  js/buildings.js        procedural buildings + facade shader
  js/props.js            lamps, traffic signals, bridge, billboards, neon, fountain
  js/water.js            ocean + pools
  js/vegetation.js       grass, trees, palms
  js/weather.js          day/night + weather
  js/vehicles/models.js  39 vehicle models + paint shader
  js/vehicles/vehicle.js vehicle physics, damage, lights
  js/characters.js       skinned humans + dogs + animation
  js/player.js           player controller + cameras + combat
  js/traffic.js npc.js police.js   AI
  js/shops.js missions.js ui.js audio.js fx.js input.js game.js main.js
  vendor/three/          three.js r188 (MIT)
android/                 Android Studio / Gradle project (WebView wrapper)
.github/workflows/android.yml   CI: APK build, release upload, Pages deploy
```

## Building the APK yourself

Requirements: JDK 17 and the Android SDK (Android Studio installs both).

```bash
cd android
./gradlew assembleDebug
# -> android/app/build/outputs/apk/debug/app-debug.apk
```
The Gradle build copies `web/` into the APK assets automatically. A fixed, public debug keystore
(`android/app/debug.keystore`, password `android`) is committed on purpose so every new build installs over
the previous one. It's a debug key, so don't use it to publish to the Play Store; make your own release key for that.

## Troubleshooting

* **"App not installed"**: uninstall any older copy signed with a different key, then install again.
* **Black screen / very slow**: your device may lack WebGL 2, or the GPU is too weak. Update *Android System
  WebView* / Chrome from the Play Store, then try Settings → Graphics **Low** and FPS limit 30.
* **No sound**: Android needs a tap before audio can start; press *Continue / New Game*.
* **CI failed**: open the run in **Actions** and download the `build-log` artifact; the Gradle output is
  there in full. Re-run the job: the usual cause is a temporary download failure of the Android SDK or Gradle.
* **Web build job failed**: switch Settings → Pages → Source to **GitHub Actions**, then re-run the job.
  The APK job does not depend on it.

## Credits & licence

Game code: written for this repository. three.js © three.js authors, MIT licence (`web/vendor/three`).
All names of brands, businesses and places are fictional.

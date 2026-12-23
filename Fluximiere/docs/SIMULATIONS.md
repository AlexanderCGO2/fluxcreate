# Simulations

Smoke, sparks, water and 3D type are clips on the picture tracks. The settings are the shared scene format in `FluxFX/scenes.mjs`, which FluxFoto also uses. FluxEffects (`Haidini/src/embed.ts`) draws them. No AI is involved, and nothing leaves the computer.

## What is stored

- `clip.type: 'scene'` with `clip.scene`: the kind, its settings and its place, as in FluxFX. No picture is stored; it is calculated again when needed.
- `clip.sourceIn` is how long the simulation has been running when the clip starts ("Running for"), and `clip.playbackRate` is its speed. Trims, splits, ripple edits and speed changes therefore treat a simulation like footage. It cannot start before its beginning. 3D type stands still, so it has no such limit.
- `clip.scene.keyframes` can move Across, Down and Size, and for 3D type also Turn and Tilt. Keyframe times count in the running time of the simulation. All other settings apply to the whole clip, because changing one starts the simulation again.
- `clip.scene.behind` names an outline in `project.outlines`. See below.
- A project with a simulation is saved as version 5. Older releases refuse it instead of dropping the clip.

`src/simulations.mjs` holds the rules and needs no browser. `src/scene-stage.mjs` draws, and `src/ClipScene.jsx` is the panel.

## Behind something

The person selects something in the footage below, and follows it through the shot, exactly as for an [effect area](EFFECTS.md#areas). The simulation then appears behind it. Only the part of the shot that the simulation covers is followed. Where that footage does not show, the simulation is in front.

## Water

Water shows the picture of all tracks below it: bent, tinted and mirrored, with their effects. It is drawn by the same code as water in FluxFoto. A turned or smaller water clip sees the part of the picture that it covers. With no picture clip below, water keeps the plain glossy look.

The water contains the picture, so it is drawn again whenever something below changes. In the paused monitor, a checksum of the picture below decides that. During playback the water, and the footage seen through it, can trail the footage around it. At a cut into a water clip, the water appears as soon as it has seen the new footage.

Measured on 23 December 2026 at 1920 × 1080 without a graphics card (software drawing, four processor cores): an exported frame took about 400 ms with this water, 265 ms with plain water and 20 ms with neither. In playback the water changed about 5 times a second, against 9 for plain water.

## Preview and export

Drawing a simulation takes longer than one frame may wait. The monitor shows the newest finished picture and asks for the next, so during playback a simulation can trail the footage. The paused monitor, still export and movie export wait for the exact picture and are the same. Effects, areas, opacity and fades work on simulations as on other clips.

Jumping back calculates the simulation again from its beginning, which takes longer the later the moment is. The second half of a split takes over the running simulation of the first half.

## Limits

- Up to four simulations can show at the same time, because each needs a graphics context of its own.
- Real-time WebM export refuses simulations. The precise exports support them.
- A simulation does not react to the footage: smoke does not light it, and nothing bounces off things in the picture.
- The camera is not tracked. On a moving shot, keyframes have to keep a simulation in place.
- Weaving a simulation into a scene by depth is only available for photos in FluxFoto.
- Motion exchange (`.flux.md`) and EDL leave simulations out, and say so.
- Speed has not been measured on a graphics card.

## Checks

`node --test tests/simulations.test.mjs` covers the rules. `pnpm test:effects --part=scenes` compares monitor, stills and a decoded movie in a real browser and uses the panel. `--part=areas` includes going behind a selection, with a stand-in for the model.

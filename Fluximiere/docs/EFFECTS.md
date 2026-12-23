# Effects, looks and preview copies

FluxVideo uses the effect stack and engine in `FluxFX`, the same ones as FluxFoto, so a look gives footage and photos the same colors. Read `FluxFX/README.md` for the format.

## What is stored

- `clip.fx` is a FluxFX stack. Every picture clip can have one: video, image, title and card.
- `clip.type: 'adjustment'` has no picture. Its stack changes everything on the tracks below it, and its opacity is the strength.
- Keyframe times are seconds on the clip's own clock. `clip.fxOffset` says how much of that clock was trimmed away, so trims, splits, ripple, rolling and slide edits never rewrite a keyframe.
- `effect.area` limits one effect to a part of the picture. See [Areas](#areas).
- A project with effects or an adjustment clip is saved as version 3, and as version 4 when an effect has an area. Older releases refuse it instead of dropping the effects. Without them the version is unchanged. [Simulation clips](SIMULATIONS.md) make it version 5.

`src/effects.mjs` holds the rules and needs no browser. `src/effect-renderer.mjs` draws. Which frame is showing still comes from `src/frame-time.mjs` alone.

## Areas

Each effect of a clip can work inside or outside an area. Position and size are shares of the clip's own picture, so an area fits any copy or export size and moves with the clip.

- **Ellipse and rectangle** can be dragged on the monitor. Across, Down, Width, Height and Turn can each have keyframes.
- **Selections** (`shape: 'outline'`) are made by click or box. The outline of every followed picture is kept in `project.outlines`, tied to the picture number of the footage, not to the clip. Trims, splits, slips and speed changes therefore keep it in place, and several effects or clips can share one. Before the first and after the last outlined picture, the outline stands still. An outline that nothing uses is removed when the edit is committed.

An outline is a list of closed loops in 4096ths of the picture, traced from the model's 256 by 256 scores. It takes a few hundred bytes a picture.

The person decides what to select and where it is right. The model only proposes. **Follow** starts from the outline on the picture shown, asks the model for the same thing on the next picture, and keeps the guess most like the last outline. It stops by itself at a cut to another shot, and when the new outline shares less than half with where it was expected. The pictures up to there are kept. **Fix here** corrects one picture, and following again from there replaces what came after. `src/follow.mjs` holds these rules, `src/areas.mjs` the format.

The model is the one FluxFoto uses for Smart Select (SAM 2.1 Tiny). It is downloaded once after asking, runs on this device, and footage is never uploaded. Shapes work without it. Areas stay with their clip when a look is saved or downloaded.

## Preview and export

The paused monitor, still export and movie export draw the same picture at full quality from the original footage. If effects cannot be drawn, the monitor shows the clip without them and says so, and an export stops with an error. A look is never silently left out.

During playback the quality menu above the monitor decides. Auto starts at full detail, and after a second below 85% of the wanted frame rate it draws effects at half, then quarter size.

**Preview copies** are smaller versions of large footage, with a long edge of 960 pixels. They are made on request from the media bin and used only during playback. They stay on this device, up to 2 GiB with the longest unused dropped first, and are never part of a project or an export.

## Looks

Looks can be saved, downloaded as a file, and read from a FluxFoto project. Each studio keeps its own list, because browsers separate storage by address. Opening a FluxFoto project keeps the effects on its photos editable where they look the same here. Otherwise the clip shows the finished picture from FluxFoto, with its effects drawn in, and a notice says so.

## Checks

`node --test tests/effects.test.mjs` covers the rules. `pnpm test:effects` compares monitor, stills and decoded movies in a real browser and uses the panel. Add `--part=picture`, `copies`, `panel`, `areas` or `scenes` to run one part. `areas` uses a stand-in for the model. `--part=model` follows a real shot with the real model; the top of the script names what it needs. Set `FLUXCREATE_TEST_BROWSER=chromium` to use Playwright's Chromium instead of Edge.

## Limits

- Depth blur and depth haze are not available. Living Light works without relief and shadows. Painted areas from FluxFoto cannot be edited here, because they fit one photo and not moving footage.
- Following looks at one picture at a time and has no memory of earlier ones. Something that is hidden for a moment, or passes a lookalike, can be lost or swapped. Watch the result once and fix where needed.
- Outlines come from a 256 by 256 map, so hair and other fine edges are approximate. Soft edge hides some of that.
- Following has not been timed on a graphics card. Without one, each picture can take many seconds; the panel shows the time left.
- Playback speed has not been measured on a graphics card.
- Motion exchange (`.flux.md`) and EDL do not carry effects, adjustment clips or simulations, and say so.
- Position, scale, opacity and volume of a clip cannot be keyframed. Only effect settings, effect strength and the place of a simulation can.
- Colors are 8-bit sRGB on input and output. HDR footage is not color managed.

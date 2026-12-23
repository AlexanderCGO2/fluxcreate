# Effects, looks and preview copies

FluxVideo uses the effect stack and engine in `FluxFX`, the same ones as FluxFoto, so a look gives footage and photos the same colors. Read `FluxFX/README.md` for the format.

## What is stored

- `clip.fx` is a FluxFX stack. Every picture clip can have one: video, image, title and card.
- `clip.type: 'adjustment'` has no picture. Its stack changes everything on the tracks below it, and its opacity is the strength.
- Keyframe times are seconds on the clip's own clock. `clip.fxOffset` says how much of that clock was trimmed away, so trims, splits, ripple, rolling and slide edits never rewrite a keyframe.
- A project with effects or an adjustment clip is saved as version 3. Older releases refuse it instead of dropping the effects. Without them the version is unchanged.

`src/effects.mjs` holds the rules and needs no browser. `src/effect-renderer.mjs` draws. Which frame is showing still comes from `src/frame-time.mjs` alone.

## Preview and export

The paused monitor, still export and movie export draw the same picture at full quality from the original footage. If effects cannot be drawn, the monitor shows the clip without them and says so, and an export stops with an error. A look is never silently left out.

During playback the quality menu above the monitor decides. Auto starts at full detail, and after a second below 85% of the wanted frame rate it draws effects at half, then quarter size.

**Preview copies** are smaller versions of large footage, with a long edge of 960 pixels. They are made on request from the media bin and used only during playback. They stay on this device, up to 2 GiB with the longest unused dropped first, and are never part of a project or an export.

## Looks

Looks can be saved, downloaded as a file, and read from a FluxFoto project. Each studio keeps its own list, because browsers separate storage by address. Opening a FluxFoto project keeps the effects on its photos.

## Checks

`node --test tests/effects.test.mjs` covers the rules. `pnpm test:effects` compares monitor, stills and decoded movies in a real browser and uses the panel. Add `--part=picture`, `copies` or `panel` to run one part. Set `FLUXCREATE_TEST_BROWSER=chromium` to use Playwright's Chromium instead of Edge.

## Limits

- Effects limited to a painted or moving area, depth blur and depth haze are not available. Living Light works without relief and shadows. Opening a FluxFoto project that uses them says what was left out.
- Playback speed has not been measured on a graphics card.
- Motion exchange (`.flux.md`) and EDL do not carry effects or adjustment clips, and say so.
- Position, scale, opacity and volume of a clip cannot be keyframed. Only effect settings and effect strength can.
- Colors are 8-bit sRGB on input and output. HDR footage is not color managed.

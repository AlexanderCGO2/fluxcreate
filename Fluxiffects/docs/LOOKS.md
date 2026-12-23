# Looks on layers

FluxMotion uses the effect stack and engine in `FluxFX`, the same ones as FluxFoto and FluxVideo, so a look gives a layer the same colors in every studio. Read `FluxFX/README.md` for the format.

## What is stored

- `layer.fx` is a FluxFX stack. Every layer with a picture can have one: text, shapes, images, video and 3D scenes. Audio and null layers cannot.
- Keyframe times are seconds on the layer's own clock. `layer.fxOffset` says how much of that clock was trimmed away, so a trim or split never moves a keyframe in the composition.
- A project with a look is saved as version 2. Older releases refuse it instead of dropping the look. Without a look the version stays 1 and the file is unchanged.

`layer.effects`, called **Basic effects** in the inspector, is the older set: blur, shadow, brightness, contrast, saturation, hue, grayscale, sepia and glow. It has no exact equivalent in FluxFX, so nothing is converted and existing projects render as before. A look changes the layer's own picture first. Basic effects, opacity and blending then work on the result.

`src/layer-look.mjs` holds the rules and needs no browser. `src/renderer.mjs` draws.

## Preview and export

The picture a look starts from has a size that depends on the composition, not on the preview. The paused preview, PNG and WebM therefore draw the same picture. If a look cannot be drawn, the preview shows the plain layer and says so, and an export stops with an error. During playback the look is drawn at half, then quarter size when the computer cannot keep up.

## Limits

- Effects limited to an area, and depth effects, are not supported. A project that contains one is refused with an explanation. A saved look leaves its depth effects out with a notice.
- There are no adjustment layers. A look belongs to one layer.
- The AI assistant neither sees nor changes looks. Its other edits keep them.
- Playback speed with looks has not been measured on a graphics card.
- Each studio keeps its own list of saved looks, because browsers separate storage by address. Download a look as a file to move it.

## Checks

`pnpm test` covers the format. `pnpm test:looks` compares preview, still and decoded movie as pixels and uses the panel. Set `FLUXCREATE_TEST_BROWSER=chromium` to use Playwright's own browser.

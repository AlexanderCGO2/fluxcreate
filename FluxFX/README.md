# FluxFX

The effects engine shared by the FluxCreate studios. FluxFoto, FluxVideo and FluxMotion use it; FluxEffects is meant to follow.

It has three parts that can be used apart:

- `format.mjs` is plain JavaScript with no browser needs. It checks, describes and animates an effect stack.
- `engine.mjs` draws a stack with WebGL 2, in linear light with 16-bit float colors.
- `ai/` runs selection, cut-out and depth models in the browser, in a worker of its own.

## The format

```json
{
  "version": 1,
  "effects": [{
    "id": "a-unique-id", "effect": "glow", "version": 1, "enabled": true,
    "settings": {"amount": 35, "size": 40, "threshold": 50},
    "opacity": 1, "blend": "normal", "mask": null,
    "keyframes": {"amount": [{"time": 0, "value": 0, "ease": "smooth"}, {"time": 1.5, "value": 35, "ease": "smooth"}]},
    "author": "you", "note": ""
  }]
}
```

- Effects apply from first to last. Order matters.
- `author` is `you`, `ai` (an AI suggested this ordinary, editable effect) or `ai-pixels` (an AI made pixels). `note` holds a short reason.
- `keyframes` can animate any number setting and `opacity`. Time is in seconds. `ease` is `linear`, `smooth` or `hold`, and describes the way to the next keyframe.
- `mask` covers the whole picture at any resolution. It uses the FluxFoto mask format, plus `invert` and `feather` (0 to 100).
- `normal` blends in linear light. The other blend modes work on sRGB values, like the browser canvas.
- `depth` (optional, beside `effects`) is a depth map of the picture: a PNG with its `width`, `height`, `encoding` (`gray`, or `rg16` for 65,536 steps), `flip`, `author` and `note`. White is near. Distances are relative, never meters. Effects marked `needs: 'depth'` do nothing without it.
- Always pass stored data through `normalizeStack`. It throws a readable error, or returns `null` for an empty stack.

**Published effects never change.** A saved picture must look the same in ten years. To improve an effect, add a version to `EFFECTS` and a shader named `effect@version`. Never edit a published one.

## The engine

```js
const engine = createEngine();
if (!engine.supported) show(engine.reason);
engine.setSource('photo', imageOrCanvasOrVideoFrame, {width, height});
engine.setMask(effectId, canvas, {width, height, channel: 'alpha', feather: 15});
engine.setDepth('photo', values, {width: 770, height: 518, source: 'photo'}); // 0 far to 1 near, only if the stack has depth
engine.paint(context2d, {source: 'photo', stack, width, height, time: 0, depth: 'photo'});
```

- `channel: 'alpha'` reads coverage from transparency. `channel: 'luma'` reads a grayscale picture or video frame, where white is selected. Mask values are used as they are, without color conversion.
- `width` and `height` in `paint` set the detail. A smaller size is a fast preview. Large pictures are drawn in tiles.
- Spreads are shares of the picture's long edge, so an effect keeps its look at any size. Sharpen is the exception: its radius is in pixels of the source.
- Effects keep the picture's transparency.
- After a graphics reset `engine.lost` is true. Dispose of it and create a new one.

A small preview shrinks the picture before the effects, and an export applies them first. On fine, high-contrast detail the two can differ visibly, so studios should redraw at full size once the hand rests. FluxFoto does.

`setDepth` sharpens the map along the edges of its source picture, so set the source first, and set the depth again when the source changes. `paintDepth` draws the map in gray, or as a mask of everything beyond a distance.

## Look Match

`match.mjs` measures two pictures and proposes ordinary effects that bring one towards the other: Curves for light, Color wheels for tint, Grain for noise. It is plain arithmetic, with no AI and no browser needs.

```js
const measure = data => ({pixels: samplePixels(data), grain: measureGrain(data, width, height)});
const effects = proposeMatch(measure(photo), measure(reference), {parts: ['light', 'color'], strength: 70, name: 'sunset.jpg'});
```

It borrows overall tone and tint. It does not know what is in a picture, so a green meadow can tint a face green. Grain is only proposed when the calm parts of the reference are evenly noisy.

## The models

`ai/models.mjs` is the only place that names models. `JOBS` says which model does which job, with and without a graphics card. To swap one, add an entry and change its job. A model with different inputs also needs a reader in `ai/worker.mjs`.

- Nothing is downloaded until someone agrees. `status(job)` says how large the download is.
- Addresses are pinned to one revision. Every file is checked against its size and SHA-256 before use, then kept in the browser's cache, so it works without a connection.
- `createModelClient({allowed})` can refuse by throwing before a worker starts, and `stop()` ends running work. The studios use both for the one AI switch in General settings.
- Pictures are never sent anywhere. The worker reads them on the device.
- The studio's build must bundle `ai/worker.mjs` as `ai-worker.js` and copy `ai-runtime.wasm` and `ai-correct.onnx` beside it. See `FluxCreate/scripts/build.mjs`.
- Most model files come from Hugging Face repositories of individual publishers. If one disappears, host a copy and change its address.

Known limits: glass, smoke and other see-through things select poorly, so every tool that uses a model must also offer the brush or another way without AI. Depth is an estimate, and is less reliable outdoors than indoors.

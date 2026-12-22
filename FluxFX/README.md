# FluxFX

The effects engine shared by the FluxCreate studios. FluxFoto uses it today; FluxVideo and FluxEffects are meant to follow.

It has two halves that can be used apart:

- `format.mjs` is plain JavaScript with no browser needs. It checks, describes and animates an effect stack.
- `engine.mjs` draws a stack with WebGL 2, in linear light with 16-bit float colors.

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
- Always pass stored data through `normalizeStack`. It throws a readable error, or returns `null` for an empty stack.

**Published effects never change.** A saved picture must look the same in ten years. To improve an effect, add a version to `EFFECTS` and a shader named `effect@version`. Never edit a published one.

## The engine

```js
const engine = createEngine();
if (!engine.supported) show(engine.reason);
engine.setSource('photo', imageOrCanvasOrVideoFrame, {width, height});
engine.setMask(effectId, canvas, {width, height, channel: 'alpha', feather: 15});
engine.paint(context2d, {source: 'photo', stack, width, height, time: 0});
```

- `channel: 'alpha'` reads coverage from transparency. `channel: 'luma'` reads a grayscale picture or video frame, where white is selected. Mask values are used as they are, without color conversion.
- `width` and `height` in `paint` set the detail. A smaller size is a fast preview. Large pictures are drawn in tiles.
- Spreads are shares of the picture's long edge, so an effect keeps its look at any size. Sharpen is the exception: its radius is in pixels of the source.
- Effects keep the picture's transparency.
- After a graphics reset `engine.lost` is true. Dispose of it and create a new one.

A small preview shrinks the picture before the effects, and an export applies them first. On fine, high-contrast detail the two can differ visibly, so studios should redraw at full size once the hand rests. FluxFoto does.

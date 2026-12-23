# Looks

A look finishes the whole scene with the light, color, lens and film effects that FluxFoto and FluxVideo also use. Open **Looks**, choose a starting look or add effects, and adjust them. The scene itself does not change.

- The effects, their settings and their checks come from the shared engine in [`FluxFX`](../../FluxFX/README.md). The stack is stored in the optional `look` field of the project. See `src/engine/look.ts`.
- Any number can be animated with keyframes. Their times are seconds of the scene.
- Looks saved in FluxFoto or FluxVideo in the same browser appear in the list. A `.fluxlook` file or a FluxFoto project can be opened, and a look can be downloaded for the other studios.
- Images, videos and PNG frames contain the look. Transparent files keep their transparency.
- Hold **Original** to see the scene without its look. Handles stay on top and are never graded.
- Ask Flux cannot change the look.

## Limits

- Depth effects and effects with a painted area are not supported yet. Opening a look leaves depth effects out and says so. Painted areas from a FluxFoto project are dropped, so those effects cover the whole scene.
- GLB export, FluxMotion conversion and scenes drawn inside other studios (`src/embed.ts`) leave the look out. Those studios have effects of their own.
- The editor works on the size you see. Sharpen and grain can look different in a larger file.
- One look holds up to 6 MB, which matters only for large lookup tables.
- FluxEffects versions from before looks refuse a scene that has one.

## Check

`node scripts/look-smoke.mjs --staging` compares exported pixels with the calculated result.

# Drawing FluxEffects scenes in other apps

`src/embed.ts` draws a FluxEffects scene without the FluxEffects page. It uses the same code as the FluxEffects canvas (`src/components/sceneStage.ts`), so the result matches the transparent PNG export for the same scene, camera and size.

```js
import {createSceneRenderer} from '../../Haidini/src/embed.ts';

const scene = createSceneRenderer({workerURL: '/fluxeffects/simulation.worker.js'});
const {warnings} = await scene.setProject(project);
const canvas = await scene.render({
  time: 1.5, width: 1920, height: 1080,
  camera: {position: [0, 2, 20], target: [0, 1, 0], fov: 38},
  picture: {mask, depth, subject: 16, near: 10, far: 64, whiteIsNear: true},
  signal: controller.signal
});
context.drawImage(canvas, 0, 0);
scene.dispose();
```

- **Worker:** bundle `src/engine/simulation.worker.ts` as its own file and pass the address it is served at. Cloth, water, clouds and CPU particles need it.
- **Project:** the version-2 FluxEffects project object. It is validated, and an invalid one is refused while the last scene stays. Changes to colours, opacity and similar styling keep running simulations.
- **Time:** `render` resolves when simulations have reached that time. Going forward is quick; going far back recalculates from an earlier state.
- **Camera:** without `camera`, the scene's first visible camera is used, then the default view.
- **Mask and depth:** a canvas or an `ImageBitmap`, with the meaning described in [Picture scenes](PICTURE-SCENES.md). An `ImageBitmap` is uploaded once; a canvas is read again for each render. Pass a new `ImageBitmap` when the content changes. The picture itself is not drawn, except inside water. Distances left out get defaults.
- **Water:** pass the photo or frame as `picture.source` to get water that bends, tints and mirrors it. The water pixels then contain the picture and are opaque, so draw the layer over the same picture at the same place, and render again when the picture changes. Without `source`, water keeps the plain glossy look.
- **Result:** the renderer's own canvas, reused by the next render, so copy it first. `drawImage`, `toBlob` and `getImageData` on a copy give normal straight alpha.
- **Size:** up to 3840 pixels per side.
- **Order:** calls run one after another. An aborted render rejects with `AbortError`.
- **Fonts:** built-in fonts work. For fonts imported into FluxEffects, pass `loadFont(id)` returning the font data. Otherwise Helvetiker Bold is shown and `setProject` returns a warning. Built-in fonts other than Helvetiker Bold are loaded with a dynamic import, which stays out of the main file only if the app's bundler splits code.
- **Graphics contexts:** each renderer holds one. Browsers allow about 16, so share a renderer between objects and call `dispose()`.

`node scripts/embed-smoke.mjs --staging` compares real exports with this renderer. Use `--part=` with `still`, `simulation`, `volume`, `picture`, `water` or `life` to run one part.

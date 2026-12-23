# Picture scenes and transparent output

A scene can be composed into one photo or clip, and any scene can be exported without its background. This is the first step towards placing FluxEffects simulations in FluxFoto and FluxVideo. Those apps do not use it yet.

## Inputs

| Input | Meaning | Files |
| --- | --- | --- |
| Photo or clip | What the effects are built into | Images and videos the browser can open, up to 500 MB each |
| Subject mask | Greyscale, white marks the subject. A still with transparency uses its alpha instead. | Still or clip |
| Depth map | Greyscale relative depth, white is near by default | Still or clip |

Masks and depth maps can have any resolution but need the same framing as the picture (aspect ratio within 2%). A clip starts at 0 seconds of the timeline, holds its last frame and has no sound. Moving masks and depth maps follow the same time.

The project stores only a reference in the optional `picture` field: content hash, kind, file name, size, duration, and the settings `subject`, `near`, `far` (metres from the camera) and `whiteIsNear`. The definition is in `src/engine/picture.ts`. Ask Flux cannot change the picture.

## How the layers combine

- **Depth** is written to the depth buffer before the scene is drawn, interpolated as inverse depth between `near` and `far`.
- **Mask:** effects farther than `subject` are hidden where the mask is white. Soft mask edges blend.
- **Clouds and tornadoes** have no single depth. Their rays stop at the picture, or at a solid object, so they fade out where they meet it. This applies while a mask or depth map is set. Other scenes draw them as before, where a solid object inside a cloud hides all of it.
- **Water** bends the picture behind it, tints it by the depth of the water and mirrors the picture's own light and colours. Drops, froth and highlights are added for looks and are not simulated. The water's colour sets the tint, and its opacity sets how strongly all of this shows. This applies to the water surface whenever a picture is set, not to its particles.
- **Transparent layers** hold only the effects. Water is the exception: its pixels contain the bent picture, so that layer fits only the same picture. Light such as sparks and glow adds colour without covering what is behind it. Over a picture the result is `layer + picture × (1 − alpha)` on premultiplied display values.
- **Files** use straight alpha, as PNG requires. Parts hidden by the subject or the depth map are cut out, so the layer can go back over the same picture.

## Transparent files

- **PNG** for one frame.
- **PNG frames** in a ZIP, for video editors. The limit is 2 GB for each export.
- **WebM with alpha** (VP8/VP9). It plays in Chrome and Edge. Many editors ignore its alpha, so use PNG frames there.

## Limits

- Picture files stay in this browser. **Save a copy** and FluxExchange contain the reference and the file name, not the file. On another computer, choose the file again.
- Water mirrors only what the picture shows. What lies outside the frame is guessed from its nearest edge. Without a depth map, the water does not know where the ground is. Effects in front of water look as if they were behind it.
- Water in a picture casts no shadow on it, and objects standing in it are not tinted.
- Stored picture files are not cleaned up when a picture is removed.
- Conversion to FluxMotion and GLB export leave the picture out.
- Depth is read with 8 bits per pixel. In a test with smoke sprites over a real photo, 8-bit and 16-bit depth differed by more than 8 levels in 0.05% of pixels, with no visible steps.
- Glow is slightly softer over bright backgrounds in transparent files than in the preview.
- Exports are at most 3840 pixels per side.
- FluxEffects versions from before this feature cannot open a scene that has a picture. Scenes without one are unchanged.

## Verification

`node scripts/picture-smoke.mjs --staging` checks real exports in a browser with synthetic files: subject and depth hiding, transparency, clip timing, moving masks, reload and missing files. It needs `ffmpeg` and `python3`. Use `--part=` with `picture`, `clip`, `alpha`, `cloud`, `tornado`, `mask` or `solid` to run one part. The last four are slow without a graphics card.

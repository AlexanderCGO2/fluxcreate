# FluxFoto

A local layered image and graphic design studio in the FluxCreate suite. Start at **http://localhost:4321** after running `node scripts/build.mjs` and `node scripts/serve.mjs`. Keep the sibling `FluxCreate`, `FluxExchange`, `FluxFX`, and `Fluxiffects` projects beside this folder: they supply the suite shell, shared AI service, and portable scene model.

## Create and edit

- Editable demo poster with independent typography, shapes, and gradients.
- Canvas move and resize handles, numeric transforms, opacity, layer ordering, visibility, locks, duplication, and deletion.
- Selected-photo paint/erase: explicit photo target, hard round size/color/stroke opacity, canvas color sampling, isolated previews and one undo. Rectangle, ellipse, lasso and combined/inverted/feathered selections constrain each stroke with a retained clip. Originals remain intact; native and exports retain the result. See [Photo painting scope and verification](docs/PHOTO-PAINT.md).
- Separate-stroke Brush and eraser mode stores strokes as editable layers. An eraser mask removes the composite below it; reorder or hide it to change its effect.
- Text, rectangle, ellipse, solid/gradient fill, blend modes, brightness, contrast, saturation, and blur. Rectangle corners have an explicit radius control.
- Nondestructive layer masks: add a mask in Properties, choose Edit mask, then Hide with brush or Reveal with brush. Disable, remove, undo, resize, save and reopen masks without changing original image pixels. The separate Eraser tool still removes the composition underneath its stroke.
- Photo Levels: combined RGB and independent Red/Green/Blue input, gamma and output controls, with a sampled source histogram, explicit Apply and one-step undo. Reset current or all channels; original image bytes remain editable. See [Levels details and verification](docs/LEVELS.md).
- Photo Curves: combined RGB and independent channel curves with a visible graph, 2–16 numeric control points, linear interpolation, reset/bypass and explicit Apply/one undo. Originals and alpha remain intact; see [Curves scope and verification](docs/CURVES.md).
- Effect stack on photo layers: exposure, curves, haze, white balance, color wheels, .cube lookup tables, glow, halation, lens blur, sharpen, vignette and grain. Reorder, turn off, blend, paint in or limit each one, save looks, and compare with the original by holding `\\` or with a split line. The source photo is never changed. Effects need WebGL 2; without it they stay in the project and the app says so. See [FluxFX](../FluxFX/README.md).
- Smart Select (W): click or box a thing in a photo, choose how much, leave parts out, clean its edges, or find the main subject. The brush corrects any selection, also without AI, and always has the last word. The result works with masks, effects and the pixel tools.
- Depth on photo layers: an AI estimate, your own depth picture, or a simple ground. It drives Depth blur (pick the focus in the photo), Depth haze, Living Light with shadows, and placing text or shapes behind things in the photo.
- Look Match: choose a reference picture or another photo on the canvas, pick light, color or grain, and set the strength. It adds ordinary effects you can edit. It is measured on the device without AI.
- Repairs on photo layers: each accepted Clean Repair is its own piece on top of the photo. Hide or remove it at any time; the original stays untouched underneath. Its model, date and your approval are listed with it.
- The Smart Select and Depth models run on the device after a download you agree to. Photos are not uploaded for them. See `../FluxFX/README.md`.
- Crop by dragging a region; resize canvas with optional content scaling. Undo/redo keeps the last 40 edits.
- Local PNG, JPEG, WebP, GIF (first frame), and SVG import by file picker, drag/drop, or paste. Images stay embedded in the saved project.
- IndexedDB autosave on this device and origin. Save a project file for a portable backup.

### Start and finish

**New canvas** starts from your own picture (the canvas takes its shape), your words or a sketch. What you write under "What is it about?" is kept in the project as `brief`. It is a note for you: it is shown again before you export and the note is not sent to any AI. (With **Your words**, the same words also become a text layer, which AI requests can see like any other layer.)

The export dialog lists things worth a look, such as a photo enlarged past its real size, a layer outside the canvas or sample words left in a text. The list is plain measurement, says nothing about taste and never blocks an export.

A saved project also holds the finished picture, in the optional top-level field `finished` (`FluxCreate/shared/finished.mjs`): a PNG at full size, or a WebP when the PNG would pass 24 MB. If a later or damaged file can't be opened for editing, FluxFoto opens that picture as one photo layer and says so. The file itself is unchanged.

Check: `pnpm test:start-finish`.

## Compatible formats

- `.fluxoto` saves the full native project and a validated portable FluxMotion scene inside a versioned FluxCreate envelope. Other suite studios can import the portable scene; reopening in FluxFoto restores all native editing details. Projects with an effect stack are saved as project version 2 and projects with repairs as version 3, which older copies of FluxFoto refuse to open. All other projects stay version 1.
- Open compatible FluxCreate projects, native Fluxiffects/AE bridge JSON, or `.flux.md` exchanges. Import reports unsupported motion, video, parenting, and other differences.
- `.flux.md` exchanges retain editable text, shapes, supported transforms and adjustments. Brush strokes travel as SVG image layers. Eraser masks stay native; export PNG for their exact composite appearance.
- Full-resolution PNG (including transparency) and JPEG export. Bounded layered-raster PSD export preserves rendered appearance; photo paint, masks and Levels/Curves are baked into pixel layers, while native files retain their controls.
- Layered Photoshop `.psd` and `.psb` import: 8-bit RGB or Grayscale documents, saved raster layers, positions, visibility, opacity, common blend modes, and editable pixel masks. Simple horizontal text becomes editable text with a hidden original raster backup when available. Nested groups flatten into named layers.
- Photoshop import limits:64 MB file,8192 px per canvas side,32 megapixel canvas,200 layers/groups,16 group levels,48 megapixels total canvas/layer/mask pixels. Ordinary photos are limited to45 MB and32 megapixels. Photoshop structure and dimension checks run before its bitmap decoding. Photo dimensions are checked after the browser decodes the source.
- Compatibility reports describe missing layer styles, smart-object source/filter controls, adjustment controls, vector paths, clipping relationships, color profiles, and group isolation/blending. Group opacity is distributed to children and may differ from isolated Photoshop groups. Text uses browser fonts and may reflow. Pixel-mask feathering is not retained. Original PSD/PSB files remain external; keep them for Photoshop-specific features. Converted native projects retain the imported photo pixels and editable masks, not the complete Photoshop source.
- Native and Markdown exports render painted, masked or actively Levels/Curves-adjusted layers into portable PNG layers for other suite editors while retaining fully editable masks in the native FluxFoto project. PSB export, TIFF, camera RAW,16/32-bit, CMYK, Lab, Indexed and other Photoshop color modes are not included. Convert unsupported documents to8-bit RGB in Photoshop. Native After Effects projects require the FluxMotion JSX bridge.
- Portable masked layers are rasterized at up to 8192 pixels per side and 32 megapixels. Larger native layer bounds keep their placement and dimensions, with a reduced-resolution portable image. The native source and editable mask remain unchanged. Imported pixel-mask density applies throughout the layer; fill opacity combines with ordinary layer opacity. Photoshop styles with independent fill opacity are reported as unsupported.

## AI

The direction bar under the canvas is the one place for AI. It always names what it will affect, and before anything is sent it says what leaves the computer, which model it goes to and the expected cost. You keep, refuse or change every result, and a kept result is one undo step. Locked layers stay locked.

- **Change.** Colder, Warmer, Darker and the other words make three different takes from ordinary effects on this computer: free, unranked, nothing sent. Your own words go to the connected text model with the layer settings, never the picture. The answer comes back as editable commands; if it adds effects you can choose between a little, as asked and further, from that one request.
- **Repair.** Mark what should go, then say what should be there or leave it empty. The marked part and some surroundings are sent. Only pixels inside the mark can change: the app puts the new pixels in itself and compares every pixel outside with your photo before you can keep the repair. Models that accept a mask get one; for others the area is painted magenta in the copy that is sent. An area over half the photo is refused, and a repair can be softer than a very large photo, in which case the app says so.
- **New picture.** Makes a picture as a new layer, from words alone or starting from the selected photo.
- **Motion.** Sends a small copy of the photo as the first frame to a video model. The video continues if you close the page and opens in FluxLab when it is ready.
- **Ask.** Explains the canvas without changing it.

Every request is recorded before it is sent and is sent at most once: Check again asks for the recorded result instead of paying twice. Spending limits apply; see [Jobs, limits and history](../FluxLab/README.md#jobs-limits-and-history). Provider billing or connection errors are shown in the bar. Local editing does not need AI. The tests use made-up providers. A small trial with real models on 2026-12-23 covered three photos, one try each. Grok Imagine Image and GPT Image 2 repaired all three believably, FLUX Kontext Pro and Gemini 3.1 Flash Image two of three. Three text directions with Claude Sonnet 5 gave fitting looks, and both video models tried followed the direction. Veo only makes 16:9 or 9:16 video and put black bars around a 3:2 photo, so models that can keep the photo's shape are offered first.

FluxLab results arrive in a review dialog. Add a generated image or refine and add the text as an editable layer; one undo removes the addition.

## Shortcuts

I sample canvas color · V move · W Smart Select · B brush · E eraser · T text · R rectangle · O ellipse · C crop. Delete removes an unlocked selected layer. Arrow keys nudge; Shift nudges by 10 px. Ctrl/Cmd Z undo, Shift Z or Ctrl Y redo, S save, O open, D duplicate. Escape cancels a crop or dialog. / moves to the direction bar.

## Checks

`node --test tests/model.test.mjs` validates model boundaries, atomic AI edits, locks and selection, media-free AI context, compatible scene conversion, and crop/resize geometry. `node scripts/browser-smoke.mjs` exercises the real Edge canvas, pixels, undo/redo, autosave, brush/import, native and PNG downloads, resize, and light/dark layouts. Screenshots and reports are written to `artifacts/browser`.

Explicit document crop and “Scale layers with canvas” operations affect every layer, including locked layers, so the composition keeps its appearance. Layer tools and AI preserve individual locks; AI canvas edits never rescale layer contents.

`node scripts/effects-smoke.mjs` drives the effect stack like a person, and `node scripts/effects-engine-smoke.mjs` compares every effect's preview, export and tiles. `node scripts/photo-tools-smoke.mjs` drives Smart Select, Depth and Living Light; `node scripts/look-match-smoke.mjs` drives Look Match; `node scripts/direction-smoke.mjs` drives the direction bar against a provider made up on this computer, so nothing is paid (`--part=change|repair|repair-no-mask|more` runs one part); `node scripts/ai-worker-smoke.mjs` checks the models alone. Both use real model files when `FLUX_MODELS` names a folder that holds them. Set `FLUX_BROWSER` to use a browser other than Edge.

## Photoshop parser and verification

Uses pinned `ag-psd`31.0.2. The upstream README limitation list is stale about PSB: the [reader source](https://github.com/Agamnentzar/ag-psd/blob/master/src/psdReader.ts) accepts PSD version1 and PSB version2, and its writer exposes `psb:true`. FluxFoto tests both formats using genuine writer-generated files. The importer follows the upstream [deferred image decoding guidance](https://github.com/Agamnentzar/ag-psd#use-in-production-environments-and-handling-unsafe-user-provided-data), inspects every layer/mask bound, and only then decodes pixels.

`node --test tests/*.test.mjs` runs the complete unit regression suite. `node scripts/photoshop-smoke.mjs` runs 10 real Edge Photoshop/photo workflows: PSD, PSB, editable text/masks, reveal/hide, disable/remove, undo/redo, native save/reopen, portable rendering, transparent PNG pixels, JPEG/PNG/WebP, rectangle corners, and failed-import atomicity. Run the tests first to generate the fixture files under `artifacts/photoshop`. `node scripts/portable-mask-smoke.mjs` checks allocation limits on a real 16384-square layer and verifies exported PNG pixels and original geometry. The existing 25-check browser suite remains passing.

### Pixel editing and multiple layers

Use Selection or Lasso, then New/Add/Subtract/Intersect to combine areas. Selected-photo Brush/Eraser captures the active selection and feather at stroke start; later deselection does not alter committed marks. Copy/Cut operates on one selected layer; Paste inserts a separate image at its original position. Fill creates a new image layer, and Hide/Cut masks the original. This clipboard is local to the open FluxFoto workspace, not the operating-system clipboard. Ctrl/⌘ toggles layer selection, Shift selects a range; drag, arrow keys, duplicate/delete and ordering work on the selected set. Unlock every selected layer before a batch edit. Nested layer groups and pixel retouching remain separate work.

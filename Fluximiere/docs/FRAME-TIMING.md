# Frame timing

Clip times are saved in seconds, unchanged from earlier projects. Which frame is showing is decided in whole frames, in `src/frame-time.mjs`, and nowhere else. The monitor, still export and movie export all use it.

- **Cuts.** Seconds such as 7/30 + 2/30 land a rounding error away from 9/30. A clip covers the frames from `clipFrames`, so clips that touch share one boundary: no blank, repeated or skipped frame.
- **Reading footage.** Containers round frame times; WebM rounds to whole milliseconds. Sources are read 1 ms after the wanted position so that a frame starting slightly late is still reached.
- **Stills** use the same decoder as movies. A video element can report a finished seek before its new picture arrives.
- **Edits.** The playhead rests on frames. Dragged edges, typed start and duration, added clips and AI timing changes go to the nearest frame. Existing clips are not moved when a project opens.
- **Rates.** Measured or typed 23.976, 29.97, 59.94 and similar rates become the exact n × 1000/1001. A project already saved at a rounded rate keeps it, because its cuts sit on that grid.
- **Labels.** 29.97, 59.94 and 119.88 use drop-frame timecode, written with `;` before the frame number. 23.976 counts 24 labels a second.
- **Export length.** Rounding noise no longer adds a frame. A sequence that ends partway through a frame keeps its typed duration, with a shorter last frame.

## Live playback

The sound clock leads. A playing picture is steered to it by playing slightly faster or slower; only a gap over 0.3 seconds is closed with a seek. Upcoming pictures are opened 1.5 seconds early and, where the source has room before the cut, started 0.3 seconds early so they are already moving at the cut.

The video elements are never on the page, so Chrome may refresh their picture only a few times a second. An outstanding `requestVideoFrameCallback` prevents that.

## Checks

`node --test tests/frame-time.test.mjs` covers the arithmetic. `pnpm test:frames` builds footage in which each frame carries its own number, then reads the numbers back from exported movies, still images and the monitor. `pnpm test:sync` plays that kind of footage in the editor and compares the picture with the sound clock. `pnpm test:export-sync` exports a long clip with effects through the export dialog and compares flashes in the picture with clicks in the sound. Set `FLUXCREATE_TEST_BROWSER=chromium` to use Playwright's Chromium instead of Edge.

**One-minute export, 23 December 2026.** 1920 × 1080 at 30 frames a second, eight cuts of one shot, five effects on every piece (exposure with keyframes, color wheels, glow, vignette, grain), exported as MP4. All 1,800 frames and all 38 flashes and clicks were there. Read back in the browser, sound and picture were 0.0 ms apart from the first to the last. FFmpeg put the sound a constant 6.5 ms later, against 33.3 ms for one frame. The browser was Chromium without a graphics card and without an AAC encoder, so the movie had H.264 picture with Opus sound. The export uses AAC wherever the browser can encode it, and this run does not cover that. A ten-second export at 29.97 frames a second and 640 × 360 gave 0.0 ms as well.

## Limits

Live playback is close, not exact: within 2 frames of the sound clock on small synthetic footage in Chromium. Large files on slow computers, and the delay of the sound device itself, have not been measured. The exact frame shows when paused. Variable-frame-rate footage and drop-frame EDL files have not been qualified.

# FluxVideo versus Adobe Premiere Pro: gaps and delivery plan

Source review: 2026-10-09. This document describes the current implementation and a proposed order of work. It does not claim Premiere parity or completion of planned features. **Working** means the stated workflow is implemented; **Partial** identifies restrictions; **Missing** means no complete workflow is present. Historical checks are in [OPTIMIZATIONS.md](OPTIMIZATIONS.md); this review did not rerun the entire browser suite.

FluxVideo can assemble browser-decodable picture and sound, edit cuts, create simple titles and preserve native projects. The audio/export increment now adds a bounded AudioWorklet mix, actual waveforms, audible forward/reverse scrubbing and precise audio-inclusive WebM. See [implemented scope and measured checks](AUDIO-ENGINE.md); professional mixing, long-source decoding and hardware latency validation remain incomplete.

## Evidence and comparison scope

Inspected `src/main.jsx`, `model.mjs`, `renderer.mjs`, `timeline-import.mjs`, model/import fixtures, README and optimization backlog. Native projects contain one sequence, assets and clips. Supported clip fields include timing, constant speed, transform, opacity, simple fades, volume/mute and basic title/card properties. Effect stacks with keyframes and adjustment clips were added later, see [effects](EFFECTS.md). There is no transition, caption, transcript or audio-bus model.

Adobe's [current Premiere help index](https://helpx.adobe.com/premiere/desktop.html) provides the baseline categories; [professional editing objectives](https://certifiedprofessional.adobe.com/premiere) cover media management, sequence editing and output. [Color-management documentation](https://helpx.adobe.com/premiere/desktop/correct-color/set-up-color-management/about-color-management.html) demonstrates why an RGB browser canvas is not a managed grading pipeline. This comparison separates broadly established workflows from optional or beta capabilities; it does not promise exact Adobe UI or plugin compatibility.

## Capability inventory

Priorities: **P0** protects work and deliverable correctness; **P1** completes common editing jobs; **P2** expands production capability; **P3** covers specialist workflows and ecosystem parity.

| Area | State today | Remaining gap and priority |
| --- | --- | --- |
| Project/sequence model | Partial: one editable sequence with duration/background and native save/open | P1: multiple sequences, sequence duplication/tabs, selectable size/fps/aspect presets; dimensions/fps are currently mostly read-only in the UI |
| Media bin | Partial: local embedded assets, basic type/name list and relink controls | P1: folders, search/filter, metadata columns, thumbnails, usage count, source ranges and remove/replace management |
| Ingest | Partial: browser-compatible MP4/WebM, images and MP3/WAV; file-size and decode checks | P1: codec report, orientation and source-range validation. P2: transcode/proxy pipeline and image sequences; no broad camera/RAW/container guarantee |
| Source monitor | Missing dedicated source viewer | P1: inspect footage, mark In/Out, insert/overwrite at playhead and source match-frame |
| Track model | Working subset: V1–V16 and A1–A16, track order, per-clip locks/mute | P1: track locks/mute/solo/targeting/sync-lock as persistent state, add/remove/rename tracks and keyboard movement |
| Basic cuts | Working: move, edge trim, split, duplicate, delete and clip timing inspector | P1: snapping, multi-selection, clip groups, copy/paste and consistent keyboard trim operations |
| Advanced trimming | Partial: atomic ripple delete/start/end trim with explicit track scope; bounded numeric/frame/drag slip, adjacent-pair rolling trim and three-clip slide using measured source durations and one-step Undo | P1: extending ripple trims, linked slips/rolls/slides, insert/overwrite and persistent track targeting. Ripple cuts through fades reject; rolling and slide reject fades, overlapping groups and missing source handles. See [ripple editing](RIPPLE-EDITING.md), [slip editing](SLIP-EDITING.md), [rolling trim](ROLLING-EDITING.md) and [slide editing](SLIDE-EDITING.md) |
| Linked picture/sound | Partial: explicit aligned video/audio pairs, separate decoded soundtrack, link/unlink, pair highlighting, synchronized move/trim/split/duplicate/delete with one Undo and native v2 | P1: J/L extents, automatic sync, multi-audio groups, linked ripple/slip/roll/slide/retime and imported link reconstruction. Unsupported operations require explicit unlinking; see [linked editing](LINKED-EDITING.md) |
| Markers/navigation | Partial: playhead seeking, frame steps, start/end and timeline zoom | P1: clip/sequence markers, next/previous edit, timecode entry, J/K/L shuttle, range selection and navigable search |
| Timebase accuracy | Working: one frame grid decides what the monitor, still export and movie export show at whole and NTSC rates; playhead, drags, typed timing, additions and AI timing edits land on whole frames; drop-frame labels at 29.97/59.94. See [frame timing](FRAME-TIMING.md) | P1: live playback measured on large footage, drop-frame EDL, variable-frame-rate footage and out-of-range clip repair |
| Transforms | Partial: model supports x/y/size/rotation; main inspector exposes x/y/opacity | P1: complete transform/crop/fit controls and direct monitor handles; clear pixel aspect/orientation behavior |
| Keyframes | Partial: every effect setting and effect strength, with linear, smooth and hold easing, kept through trims and splits. See [effects](EFFECTS.md) | P1: transform/opacity/audio keyframes and property lanes |
| Retiming | Partial: constant positive speed 0.1×–16× for media | P2: reverse, freeze, rate stretch, time remapping and interpolation; audio pitch policy and source-bound behavior must be explicit |
| Transitions | Partial: individual clip opacity/volume fades | P1: real two-clip dissolve/audio crossfade with handle checks. P2: additional transitions and transition presets |
| Effects/compositing | Partial: ordered FluxFX stack on picture clips, blend modes per effect, adjustment clips, and areas per effect: shapes with keyframes, and selections by click that are followed through a shot; depth blur, mist and light by estimated depth; same result in monitor, stills and movies. See [effects](EFFECTS.md). Smoke, sparks, water and 3D type as clips, see [simulations](SIMULATIONS.md) | P2: crop, clip blend modes, masks that cut out a clip, keying, motion tracking |
| Titles/graphics | Partial: plain editable title, lower-third preset, basic alignment/size/color and cards | P1: font choice, style presets, placement controls and safe areas. P2: rich text, shape graphics, reusable animated templates; no native MOGRT engine |
| Captions/subtitles | Missing | P1: timed caption tracks, SRT/VTT import/export, burn-in and style editing. P2: broadcast formats, translation and accessibility review |
| Transcript editing | Missing | P2: transcription, word timing/speakers, transcript-driven cuts and correction workflow; cannot operate solely on generated prose |
| Color correction | Partial: exposure, white balance, curves, color wheels, `.cube` tables and looks shared with FluxFoto | P2: scopes and match workflow; then defined input/working/output color spaces and HDR handling |
| Audio playback | Working bounded mono/stereo AudioWorklet mix, shared source timing/gain/fades, independent opacity | P1: device-change/long-source qualification; professional routing remains limited |
| Real-time audio scrubbing / scratching | Working bounded ruler audition, ±4× signed Scratch and J/K/L shuttle; ramps and crossfades | P1: hardware listening and measured input-to-speaker latency; source proxies and sustained stress qualification |
| Pitch-preserving time stretch | Missing | P2: a separate mode for changing duration/speed while retaining pitch; scratching normally changes pitch with signed playback speed and must remain a distinct control |
| Audio waveforms/meters | Working worker-generated source min/max peaks and worklet output peak meter | P1: multiresolution disk cache, channel/loudness metering and editable automation |
| Audio mixing | Missing mixer/bus model | P1: gain/pan, track/master mix, headroom and clipping warnings. P2: channels/submixes, EQ/compression, loudness targets and automation |
| Recording/audio repair | Missing | P2: voice-over recording, noise/speech cleanup, ducking and sync tools; preserve source audio and make derived changes reversible |
| Movie export | Working bounded precise MP4 (H.264) and WebM (VP9/VP8) with stereo sound; explicit real-time and picture-only choices | P1: output presets, disk streaming and broader device/codec qualification |
| Still export | Working PNG using isolated media and awaited exact source seeks | P1: range/sequence export and color metadata |
| Render queue | Partial: cancellable precise export with progress, output budgets and cleanup | P2: durable/background jobs, restart recovery, batch presets and native encoders |
| Proxies/performance | Partial: preview copies on request and a playback quality menu that can adapt by itself; not measured on a graphics card | P1: prune unused decoders and cache indexes; P2: background copies and optimized long-timeline rendering |
| Local high-performance edition | Partial: local Node-served browser version already exists | P1: benchmark the media/render path locally. P2: optional desktop shell/native helper for streaming decode/encode and file access; a wrapper alone does not improve the current algorithms |
| Multicam/nesting | Missing live sequence model | P2: nested sequences first, then synchronized angles, angle switching and audio-follow rules. Imported nested/multicam content currently needs replacements |
| Native save/recovery | Working: JSON envelope with embedded media, autosave, undo/redo, recovery quarantine and atomic imports | P0: keep these guarantees during schema/media-store migration; P1: visible storage budgets and complete backup packaging |
| Premiere import | Partial: actual gzip/plain XML PRPROJ graph parser with sequence choice and offline clips | P1: richer per-clip diagnostics/verified schema coverage. Effects, grading, MOGRT, variable speed, routing and full Adobe round-trip remain unsupported |
| XML/EDL exchange | Partial: legacy xmeml import; restricted CMX3600 V-track cuts in/out | P1: supported xmeml export and clear feature mapping. P2: richer interchange; modern FCPXML, AAF/OMF are not implemented |
| Suite interchange | Partial: native source plus portable scene, FluxExchange, text/shapes/media/timing with conversion warnings | P1: preserve semantic track/link/transition data when both apps support it; source-preserving placed objects are not a finished workflow here |
| 3D content | Missing live 3D compositor in this app | P2: linked or rendered Flux3D/Fluxiffects output; current conversion skips live scene3d with guidance rather than pretending to flatten it |
| Generated media handoff | Working: persisted FluxLab video/audio/image bytes with playable review, then source-bin import | P1: source provenance, range placement and generated alternatives. Handoff does not imply movie export contains sound |
| AI edits | Working: typed reviewed cuts/title/timing changes, selection/lock enforcement, one undo step, no media/path payload | P1: source-range-aware validation and edit summaries; P2: transcript/media analysis with explicit provider scope and cost |
| AI media tools | Partial: FluxLab generation is separate from timeline editing | P2: explainable footage search, caption/transcript workflows and optional frame extensions; no existing equivalent of all Adobe generative tools |
| Collaboration | Missing shared editing service | P2: review exports/comments/versioned handoff; P3: shared projects, permissions, media coordination and concurrent edits |
| Professional monitoring | Missing | P3: calibrated external monitoring, surround, broadcast output, specialized ingest and hardware integration |
| Extensibility | Missing plugin/effect SDK | P3: typed versioned extension API and isolation before plugin ecosystem claims |
| Accessibility/workspace | Partial: labelled controls, basic keyboard shortcuts, light/dark UI | P1: full keyboard clip/track selection, screen-reader feedback, dialog focus and adjustable panels. The Fit chip is currently a display, not a zoom menu |

## File compatibility is not native fidelity

| Input/output | Current contract | Required caution |
| --- | --- | --- |
| `.fluximiere` | Complete current timeline model, embedded sources and portable scene | Browser storage and JSON/base64 size are practical limits; save external backups |
| `.prproj` import | Supported sequence/track/cut graph, offsets, inferred constant speed and offline media references | Undocumented/version-varying schema; no automatic source-path fetch; no native export or lossless round-trip |
| Legacy `.xml` / xmeml | Cuts, source references/rates, stills, basic Text titles; transition timing can be resolved | Transition effects and native complex graphics are omitted; modern `.fcpxml` is a different format and is rejected |
| CMX3600 `.edl` | Non-drop V cuts; export V1 only, integer fps, nonoverlap and normal speed | No audio, extra picture tracks or reliable effect/title transfer; source relinking required |
| FluxExchange / other suite project | Active portable composition, destination-supported media/text/shapes/timing | Animation, gradients, effects, parent transforms and 3D are simplified or skipped with notices |
| PNG / WebM output | Actual isolated still rendering; precise WebM with stereo Opus and explicit compatibility/picture-only choices | Browser codec support and stated memory budgets apply; no managed-color or native-encoder guarantee |

Native project files remain the complete source for supported editor features. Original Adobe files must be retained independently. Import limits and variant-specific details are in the [README](../README.md); they are not certification of every Premiere version.

## Ordered implementation plan

### M0 — Make timing and deliverables trustworthy (P0)

1. Create a reference corpus with 24/25/30 and 24000/1001, 30000/1001 rates, source offsets, mixed media, speed changes, gaps, overlapping sound, mute/fades, offline sources and a short imported PRPROJ.
2. Introduce explicit rational timebase conversion and frame-aligned edit helpers. Validate source ranges for UI and AI commands; show repairable out-of-range clips rather than silently holding their final frame.
3. Define independent picture opacity and audio gain/fade semantics, retaining migration behavior deliberately.
4. Build an audio graph and offline stereo mix, then mux with picture using a selected, licensed implementation. Evaluate WebCodecs/browser support against a local/native or server encoder option before choosing; do not assume MP4 encoders exist everywhere.
5. Make still/movie exports prepare isolated media at exact requested times. Maintain cancellation, missing-source failure and recovery guarantees.

Acceptance: an exported test movie contains audible expected channels, fades and offsets; decoded A/V sync stays within one frame across a 10-minute reference; frame count/duration are checked at integer and fractional rates; mute and picture opacity are tested separately; missing/corrupt media cannot produce a successful-looking deliverable. Codec fallback is explicit. The 10-minute check is a target, not a claim of current support.

### M1 — Complete the editor's core interaction model (P1)

Add sequence setup, a source monitor, In/Out ranges, insert/overwrite and target tracks. Implement multi-selection, snapping, linked A/V, track locks and ripple/roll/slip/slide on a shared command model. Add full transform controls and useful keyboard navigation before adding more decorative controls.

Acceptance: build a three-minute dialogue edit with B-roll and J/L cuts without manual numeric timing for every operation; picture/sound remain linked through trim/ripple/split; locked tracks never move; undo restores all affected clips atomically. Imported fractional-rate footage retains the expected boundary frames.

### M2 — Add real audio editing and captions (P1)

Generate waveform peaks in a worker with immutable media keys and bounded caches. Add real meters, track/master gain/pan, clipping indicators and editable audio envelopes. Introduce caption segments independent of title clips, SRT/VTT conversion, styling and burn-in/export choices. Add transcription only after caption/time alignment exists.

Acceptance: waveform peaks match a known tone/silence fixture; the meter and rendered output agree; multiple tracks mix without duplicated media-element sound; caption timestamps survive native save/open and export. Correcting a transcript never shifts unrelated edits silently.

### M2a — Make scrubbing audible and evaluate the local edition (P1)

The bounded first implementation is now available; its measured checks and remaining qualification are recorded in [AUDIO-ENGINE.md](AUDIO-ENGINE.md). The steps below remain the broader target, including proxies, latency measurement and optional desktop work.

1. Build a shared audio clock and a bounded PCM cache keyed by immutable source/range. Generate waveform peaks from that same decoded data. Decode/load work stays away from the real-time processor; evict inactive ranges and expose unavailable/loading states. `decodeAudioData` operates on complete file data, so use it for bounded sources, not as a claim of incremental arbitrary-length decoding.
2. Add an AudioWorklet processor that reads PCM with a signed position/rate, interpolates samples and smooths speed changes. Connect pointer scrubbing and keyboard jog/shuttle to this transport; ramp/crossfade grain boundaries to avoid clicks, preserve source limits and mute at intentional zero speed. Keep normal playback, scratch mode and precise edit seeking distinguishable.
3. Keep pitch-preserving stretch as a separate DSP task with its own quality/latency controls and tests. Do not label a playback-rate/pitch shift as a stretch engine.
4. Measure local browser performance before choosing a desktop architecture: input-to-audio delay, glitch count, memory, source-seek time and export speed on fixed hardware. The local server already removes hosted UI/network latency; it does not remove browser decode/render limitations or AI provider network costs.
5. If benchmarks justify it, package a desktop shell with a narrowly scoped native helper for chunked decode, deterministic encoding, filesystem/media caches and codec handling. Keep the same project/command model and explicit permission boundaries. A Tauri wrapper is a delivery choice, not a speed improvement by itself; installer size, codec licensing, updates and platform-specific tests belong in the feasibility review.

Acceptance targets: audible forward/reverse scrub follows direction immediately, silence boundaries remain silent, rapid reversals do not click or leave ghost playback, and scrubbing does not alter the edit. Measure a target of under 50 ms input-to-audio response on declared reference hardware, report actual values and fallback behavior, and test overlapping clips, sample-rate conversion, source limits, cache misses and audio-device changes. A long-source test must remain within the declared memory budget. Normal export timing and full A/V sync must remain unchanged.

Technical references: [MDN AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet), [MDN decodeAudioData](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData), and [Tauri native sidecars](https://v2.tauri.app/develop/sidecar/). The browser transport and bounded cache are implemented; desktop performance gains and hardware latency remain unmeasured.

### M3 — Build a reusable effect and transition model (P1/P2)

Implement keyframes and evaluation shared by preview/export. Add transform/crop/opacity automation, two-clip dissolves and crossfades with source handles. Expand titles/fonts/styles and reusable graphics. Then add color adjustments, LUTs and scopes under an explicitly defined color pipeline, followed by masking/keying/tracking where justified.

Acceptance: preview and decoded exports match at sampled keyframe/interpolation times; transition handles are validated; nested effect order is deterministic; color tests distinguish display approximation from managed output. Adobe effects remain unsupported until an actual equivalent mapping is tested.

### M4 — Scale media and export jobs (P1/P2)

Separate immutable blobs from metadata/history and migrate existing embedded projects atomically. Prune unused decoders, cache clip order/asset lookup and virtualize long timelines. Add proxies with original/proxy identity and switchable preview resolution. Move deterministic export into a cancellable job architecture with recoverable state when the selected environment supports it.

Acceptance: measure decoder counts and memory after repeated import/delete/undo; reopening a packaged native project restores all sources; proxy toggles preserve frame/source mapping; interrupted export either resumes safely or reports a clean restart requirement. Record browser/hardware and 500/2,000-clip benchmark timings before claiming scale support.

### M5 — Expand interoperability and multiple sequences (P2)

Add multiple-sequence native schema, nested sequences and cycle checks; then multicam sync/angle edits. Export a documented xmeml subset with an explicit loss report. Improve PRPROJ diagnostics by clip location and add verified version fixtures. Complete suite object placement only when a real preview/source adapter is available; distinguish snapshot, editable conversion and live linked playback.

Acceptance: a supported cuts/titles/media-reference timeline round-trips through an independent NLE without changed timings; nested edits update references without cycles; multicam switches retain synchronized audio; each unsupported import item has a repair action. Original source bytes and native save/open remain available.

### M6 — Add AI-assisted and collaborative workflows (P2/P3)

Use transcripts, source ranges, markers and typed timeline operations for AI rough cuts, explanations and caption help. Generated media stays an explicit paid job with recoverable saved bytes. Add review comments/version snapshots before multiuser editing. Specialist monitoring, RAW ingest and plugin ecosystems require their own feasibility/licensing work.

Acceptance: AI plans cite affected clips/ranges, stay within available footage, obey locks/selection and apply in one undo step; source media is sent only for an explicit media-analysis request. Job retry cannot create duplicate billed requests. Reviewers cannot alter source edits accidentally.

## Immediate recommended batch

Start with M0: source/timebase validation and genuine audio-in-video export. Build the PCM/waveform/audio-clock foundation needed by the explicitly requested scrubbing and scratching workflow alongside that work; then complete signed jog/shuttle and measure the local edition as M2a describes. Follow with sequence presets, source viewing, linked clips and snapping. Real waveforms should replace the current decorative trace early so the UI communicates actual information. Advanced effects, multicam and autonomous editing come after those foundations. Cross-app embedded-object work elsewhere in the suite remains in progress; no new FluxVideo placement capability is claimed by this document.

## Music Video Studio preview — 17 October 2026

FluxVideo now has a dedicated music-video workspace: concept and character/scene references, song import (at least one second; longer songs use a 180-second excerpt with a five-second fade-out and preserve their full original), measured onset/tempo candidates, manual BPM/first-beat correction, beat-aligned editorial shots, editable ideas/reference assignments/locks, and an editable still/placeholder animatic with one continuous prepared soundtrack. The workspace keeps at most 128 MiB of local media; song uploads are limited to 64 MiB. Long-song originals remain downloadable; preview, analysis, direction and timeline share the faded excerpt. Metadata-only Markdown recipes can be reopened and original assets relinked by SHA256. IndexedDB saves use revision conflict checks. Native editor v1/v2 remains unchanged; production lineage stays in the separate recipe.

Gemini multimodal direction is implemented behind strict capability checks, with real full-song 8 kHz mono WAV input and bounded reference thumbnails, paged proposals, locks, cancellation, no automatic retries, and analyze_music/get_beat_grid/preview_edit inspection tools. It is mock-tested, not paid-pilot qualified. **Live listening currently blocks before inference:** the public Gateway catalog returned Gemini 4 Argon inputs text/image/PDF/video without audio on 17 October. No silent model or text-only fallback is used. Model/profile upgrades remain explicitly reviewed, not automatic catalog substitutions.

Still open: canonical PCM retention and director FFmpeg/cut-tool execution; multi-section creative timing; frame generation and Pruna takes; approved quotes/spend limits; app ownership/private hosted media; native v3/packages; durable background jobs; take review/assembly and full-song decoded export qualification. Reduced-resolution listening is for direction, not sample-accurate performance alignment. Unapplied direction proposals are temporary; durable resumable passes remain a later milestone. No paid generations were run.

See [implementation status](../../FluxCreate/docs/RELEASE-MUSIC-VIDEO-PREVIEW-2026-10-17.md) and [remaining tasks](../../FluxCreate/docs/superpowers/plans/2026-10-17-fluximiere-music-video-ai.md).


## Director image strategies — 17 October 2026

Each director proposal now chooses reference images, a start frame, or start-and-end frames for every unlocked shot, with a reason, frame prompts and a scene-continuity approach. Decisions use duration, movement, identity and transitions; duration alone does not require an end frame. Continuous-scene intent describes longer actions that could later supply several short editorial cuts, without changing the beat-aligned timing or claiming a shared generated take already exists.

Choices can be reviewed before applying, edited in each storyboard card, saved, locked and exported in the recipe. Older shots remain explicitly unplanned until a decision is made. Visual-plan changes invalidate dependent takes. This is planning only: image/video generation, supported-provider input checks, duration checks and approved-cost execution remain open. Gemini audio capability remains blocked as documented in the preview release; tests use mocked proposals and incur no generation charges. See [verification](../../FluxCreate/docs/RELEASE-VISUAL-PLANNING-2026-10-17.md).


## Music-led shot pacing — 17 October 2026

New storyboards default to Follow the music. Bounded one-second relative energy and rhythmic-activity measurements guide local shot length; nearby measured change cues favor cuts on available beats. Energetic/cinematic controls bias the feel instead of imposing a repeated duration. Uniform music may produce repeated lengths; no random variation is added. Older maps fall back to local beat density and show a prompt to reanalyze for energy data. Manual beat corrections retain measured dynamics. Locked/reviewed shots cannot be overwritten by rebuilding.

This remains deterministic audio-feature timing, not semantic verse/chorus or lyric understanding. Final holds can be longer to avoid short leftover flashes; pacing-window diagnostics remain available. Numeric timing calls remain compatible for older callers/tests, but the studio UI uses adaptive modes. See [verification](../../FluxCreate/docs/RELEASE-MUSIC-PACING-2026-10-17.md).

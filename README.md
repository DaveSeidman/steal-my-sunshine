# Steal My Sunshine! · Milestone 1

A local rehearsal for one to six people. The sun enters from the left, steers toward wrists, and exits right on the beat. The preview and guidance are separate layers. Camera frames stay in the browser.

See the [project brief](Steal-My-Sunshine-Codex-Brief.md), [visitor journey](visitor-journey.md), and [Render backend spec](render-backend.md).

The rehearsal demo runs from a fresh checkout. The local relay and comparison pages use media in `public/test-videos/`, `public/music/`, and `prop-results/`. Test footage and the local soundtrack are excluded from the source branch.

The [GitHub Pages homepage](https://daveseidman.github.io/steal-my-sunshine/) directs visitors to their email. The request email links to [instructions](https://daveseidman.github.io/steal-my-sunshine/instructions/), and the response email links to the reveal. With the local relay media and FFmpeg available, run `npm run build:mobile-relay` when the clips change. Then run `npm run build:pages` and publish `dist/` to the root of the `gh-pages` branch. Phones play a continuous file so each handoff can advance after a single initial tap.

## Run locally

With Node 22.12+ (tested using Node 24):

```sh
npm ci
npm run dev
```

Open [the local rehearsal](http://127.0.0.1:8080/rehearsal/). **Try demo** starts a simulated rehearsal with the selected group size. **Start camera** asks for front-camera access. In landscape, frame everyone and keep wrists visible for about two seconds for the automatic count-in. **Rehearse** starts another run without waiting for stable framing. **Stop** releases the camera.

The first camera run downloads MoveNet weights from TensorFlow Hub. The demo runs without camera access or model weights. Sound is an original synthesized beat. Switch off **Sound** to rehearse with the four beat lights.

## Test on phones

```sh
LOCAL_HTTPS=1 npm run dev
```

Open `/rehearsal/` at the HTTPS network URL Vite prints. The development certificate must be trusted by the phone for camera access. If the browser rejects its certificate, use a trusted development HTTPS endpoint. The ordinary HTTP LAN URL works for the demo but cannot access the camera. [Browser camera security requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#security)

Turn on **Debug** to see pose IDs, landmarks, render FPS, slow frames, long tasks where supported, actual inference rate, input size, and startup time from the tap. For an iPhone 13 mini and Android Chrome, run solo, with five participants, and with six. Check cues from about 10 feet, watch IDs when people overlap, cover one wrist, try the mirror toggle before a take, and repeat rehearsals for several minutes to check sustained frame rate and heating. FPS and slow-frame counts measure the animation loop. Camera capture drops and device temperature require separate measurement.

## Prototype settings

- [Flight settings](src/flight.ts) use a provisional 104 BPM in 4/4. The count-in, entry, each scheduled visit, and exit each get one bar. Catch dwell can resolve after beat two and departures start on beat four. The exit deadline holds even when nobody catches the sun.
- The 16:9 stage center-crops video. Coordinates are measured in the display direction, and the preview and wrists share the same mirroring transform. The provisional seam crosses both edges at 48% height with a body radius of 3.7% of frame width and a velocity of 0.32 frame widths per second.
- Camera mode starts with [MoveNet MultiPose Lightning](https://github.com/tensorflow/tfjs-models/blob/master/pose-detection/src/movenet/README.md) on TensorFlow.js WebGL. Inference cadence adapts to measured cost, and overlay resolution drops if sustained render FPS falls. To compare the accuracy and cost of smaller model inputs, open with `?poseSize=224`, `192`, or `160`. Model input size is fixed for a session.
- `?scenario=miss` hides the middle demo participant’s catch target. `?scenario=overlap` brings two simulated participants together. Try resizing mid-flight.

`npm test` covers one through six participants, missing wrists, simulated overlaps, seam position and velocity, and mirror/crop projection. `npm run build` checks TypeScript and builds a production bundle with the camera code split out.

Physical-device performance, real five-person tracking, cue legibility, and catch timing still need field validation. Spoken prompts, recording, two-clip playback, and production audio are still pending.

## Prop comparison

Open http://127.0.0.1:8080/prop-lab.html. Load an original clip on the left and its fal.ai edit on the right, then play or scrub them together. **Use camera** runs the same local tracker on live video. Local files stay in the browser. The detection rate counts frames with a yellow candidate, so check visually that the marker is on the prop. The browser baseline uses color and motion with a procedural sun and screen-space glow. Depth, hand occlusion, and prop removal are pending.

Use the same source clip for both approaches. For a controlled first pass, generate or film one fixed wide landscape shot per prop at 720p or higher, 24–30 fps, and about 8 seconds. Keep the four people visible and use the same sequence each time, with three passes and a brief hand occlusion. If staging generated footage, inspect the source for prop swaps or broken handoffs before testing. A soft lemon-sized prop can stand in for a lemon when filming with people.

For the server comparison, upload the source manually to [Kling O1 Edit Standard](https://fal.ai/models/fal-ai/kling-video/o1/standard/video-to-video/edit). Save the output as a separate file. The endpoint accepts 3–10 second MP4 or MOV inputs with a minimum resolution of 720 pixels on each side. [fal.ai input schema](https://fal.ai/models/fal-ai/kling-video/o1/standard/video-to-video/edit/api)

The [current Kling prompt](prompts/kling-sun-edit.txt) uses the merged sun still as `@Image1`. For quick iteration, trim a short section that includes a throw, a catch, and the previous holder’s empty hands. A 4-second test costs about $0.50 at the listed rate of $0.126/sec. [fal.ai pricing](https://fal.ai/models/fal-ai/kling-video/o1/standard/video-to-video/edit)

Clip 3 is a motion-preservation check. The original includes a drop to the floor and the participant stepping forward to retrieve it. The first fal edit skipped the retrieval. Inspect roughly 00:04.5–00:08.5 in the source and edit and check that the sun contacts the floor, the participant moves forward and picks it up, and the same sun rises with the original hand.

Compare prop lock through each handoff, visible glitches, face and hand changes, lighting, render time, and whether the edited clip keeps the original timing. The local detection count is a diagnostic, and the edit should be judged against the source frame by frame where a pass looks wrong. Record fal processing time and cost when you run it. The independently rendered sun remains part of the relay brief, so evaluate a flattened edit for its visual quality and check separately whether its trajectory or lighting could be reused in the relay.

For the local December 18 trial, open [the kitchen clip](http://127.0.0.1:8080/prop-lab.html?sample=1), [the outdoor clip](http://127.0.0.1:8080/prop-lab.html?sample=2), or [the indoor group clip](http://127.0.0.1:8080/prop-lab.html?sample=3) in the dev server. All three use silent copies in the ignored `prop-results/` directory. Each comparison loads its fal edit when available. The token lives in an ignored server-side `.env` file and is never used by the lab page.


[Revised model preview sheets](http://127.0.0.1:8080/model-preview.html?round=2) compare the source, the selected first-round render, and two treatments for each clip. The kitchen direction pairs LTX motion fidelity with stronger relighting and flares. The garden direction uses drawn comic effects over live action, following Omni. The indoor floor-drop direction keeps Kling’s practical-looking room light and tests a tighter tracked floor bounce.

The [Kling collection](http://127.0.0.1:8080/model-preview.html?round=kling) shows the three four-second excerpts using Kling O1. Clips 1 and 2 reuse clip 3's effects instructions and reference image, with scene details adjusted to match the source footage.

## Analyze handoff timing

Run the local source analysis before a paid edit. It reports approximate entry and exit, their evidence, and a proposed trim in seconds. With `--trim`, it writes an input file only when timing and model duration check out. Use `--entry` and `--exit` to supply visually confirmed marks when the tracker misses a crossing.

```sh
node --experimental-strip-types scripts/analyze-handoff.ts public/test-videos/steal-my-sunshine2.mp4
```

## Clip 2 replacement experiments

The [local comparison](http://127.0.0.1:8080/test-videos/clip-2-methods/index.html) includes the original, tracked compositing, moving-mask edits, and interpolation between edited stills. The tracked approach removes the detected yellow region and composites a single style reference over the original frames. The same tracking pass can export a mask for an external video editor. For this experiment the yard footage and provider output live locally in `prop-results/`.

To reproduce the local composite, use Python with `opencv-python-headless` and `numpy`, and supply the existing 24 fps cut and isolated sun PNG:

```sh
node --experimental-strip-types scripts/analyze-handoff.ts clip.mp4 --detections > track.json
python3 scripts/composite-tracked-sun.py clip.mp4 track.json sun-reference.png prop-results/local-composite
```

## Low resolution model comparison

The [three-clip comparison](http://127.0.0.1:8080/test-videos/model-prompt-round/index.html) uses four-second, 384 × 682 inputs and the [same base replacement prompt](prompts/replace-yellow-prop.txt). The excerpts start at 4.5 seconds, 4 seconds, and 4.5 seconds, respectively. Each prompt also names the action to preserve in that shot. HappyWan, Wan 2.7, and Seedance 2.5 receive the isolated sun appearance swatch. LTX 2.3 is a text-only video edit at two source-conditioning strengths. Wan 2.7 outputs at 720p, its lowest supported tier. The comparison footage remains local in `prop-results/model-test/model-prompt-round/`.

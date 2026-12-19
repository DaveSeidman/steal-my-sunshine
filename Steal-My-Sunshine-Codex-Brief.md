# Steal My Sunshine! — Codex project handoff
December 18, 2026 · Dave Seidman

## Goal
A mobile-first, invitation-based interactive holiday card from Dave, Chrystelle, Philippe, Lisabelle and Lorence. Friends, relatives, colleagues and school friends' families record a short family performance passing an autonomous miniature sun. The clips form a continuous, musical video relay, with an unexpected, personal ending. It is a creative technology showcase, not a public social network or viral referral campaign.

## Locked creative direction
- Opening prerecorded family video on the Florida beach: Lorence jumps and pulls the sun from the sky, passes it to Lisabelle, then Philippe, Chrystelle, Dave. Dave sends it out of frame to the right.
- Participants can stand together in landscape framing, phone propped on a stable surface about 10 feet away. One person is also fine. Family members can record additional takes.
- The sun has the personality of an autonomous, curious flying orb: inertia, smooth steering, soft landings, gentle mischief. It attempts to visit everyone in frame, then exits right. It is not a rigid scripted animation or an exact recreation of a fictional object.
- Entry and exit are standardized in normalized video coordinates: left entry, right exit, identical height, size, velocity, direction and visual state across clips. Middle is expressive: catch, bounce, flick, pretend to eat/spit, pass, dance, etc. The app helps recover from missed catches while guaranteeing a smooth exit.
- Sun remains an independent rendered foreground layer throughout playback. Keep the trajectory timestamped relative to video; transitions must be fluid across hard cuts, even if the video background changes. Relighting and occlusion may be separate metadata or baked into video without baking the sun itself.
- Surprise final clip: Coconut the cat at home in Brooklyn, looking out the window; sun appears outside, a warm sunbeam/pool of light forms on the floor, she walks over, stretches and lies down. Then greeting. Keep the ending secret, protected from reordering; place at the end of the chosen viewing sequence, including after the last real submission. Exact session length/queue policy TBD.
- Opening and ending are fixed editorial bookends; standard user clips are interchangeable.
- Selected music concept: LEN's "Steal My Sunshine" for the relaxed summer groove. Use a placeholder/original beat until the actual track is supplied and any required rights are cleared. Do not embed or distribute copyrighted audio by default. Music timing must be configurable; verify actual tempo/phrase grid of chosen audio rather than assume 120 BPM.
- Fogged glass/breath/doodle idea and candle game are parked, not in this MVP.

## Opening and ending poem (draft)
We found some sunshine by the sea,
Enough to share, as you will see.
So catch a little, have some fun,
And help us pass along the sun!

Through many hands, from near and far,
Our sunshine traveled like a star.
And now there's one last spot to warm,
Where Coconut can dream till dawn.

Happy holidays from the Seidmans.

## Email intent
This is not your usual holiday card, and it needs YOUR help. Gather your family/friends or play solo, prop up your phone, frame everyone, open the card, catch and pass the sunshine. No technical explanation or spoiler. No viral sharing prompt.

## Non-negotiable UX constraints
- Camera is the ONLY browser permission. Request video only after deliberate tap. No microphone, device motion/orientation, haptics, GPS, printer discovery, local network or smart-home permissions.
- Mobile first, landscape for recording, viewing works in either orientation. Support iOS Safari and Android Chrome. iPhone 13 mini is a practical baseline test device.
- Phone at about 10 ft means text must be huge, high contrast and minimal. Use music, spoken prompts, countdown, giant direction cues, illuminated target wrists and predictive paths; guidance is preview-only, not in output.
- Rehearsal before actual recording, ideally hands-free auto-start after stable framing/ready pose. Explicit Start tap unlocks audio/camera. Clear retry, review, accept, finish/add another take. No account or setup.
- No automatic upload while rehearsing or recording. Participant explicitly approves submission, and parent/guardian approves videos involving children.

## Prototype mechanics
- Use one multi-person pose model. Start with MoveNet MultiPose Lightning (up to six people, 17 landmarks), compare alternative models if actual mobile performance warrants. No separate facial or hand models. Wrists and elbows estimate hand anchors; shoulders/hips estimate body scale. Nose/ankles optional for playful interactions. Do not assume fingers/open palm detection.
- Stable short-lived person IDs, confidence filtering, smoothing and velocity estimation from timestamps; freeze participant roster for a take, tolerate brief occlusion, avoid identity swaps. Default itinerary left-to-right, allow interceptions. Mark visited after near-hand arrival/dwell.
- 2D steering state machine: ENTER (canonical trajectory), SEEK, APPROACH, LAND/HOLD, DEPART, RECOVER, EXIT. Acceleration limits, spring-damper, gentle wandering, collision radius scaled to person size. Blend to exact exit trajectory with continuous position and velocity. Deadline wins over perfect catches. No full rigid-body engine necessary.
- Tie events to audio clock/beat grid, strong beats for arrivals/departures, configurable whole-bar durations. More people get more measures. Music plays continuously across clips, not baked into silent video. Visual rhythm cue for muted devices.
- Procedural WebGL sun shader (warm plasma/molten wax, small glow/trail, squash/stretch), approximate screen-space relighting first. High-quality depth estimation/relighting optional after performance is measured; server-side processing is possible later. Separate guidance overlay from captured background. Browser playback runs no ML.
- Camera ~720p/30 fps, pose target ~15–20 Hz initially, interpolation and physics/render loop 30–60 fps, adaptive resolution/inference cadence. These are targets, not verified benchmarks. Measure real device sustained FPS, long tasks, tracking stability, frame drops, thermal impact and startup time.
- Canonical aspect ratio and normalized coordinates; mirrored preview vs recorded output must agree on direction. Normalize timestamps and trajectories for reproducibility. Test continuous sun across at least two clips before backend work.

## Product flow
1. Show family origin and existing relay; play audio only after user action. Prominent invitation to participate.
2. Camera permission and setup: phone landscape, stable surface, fit everyone, step back, spread out. Huge instructions, audio cues.
3. Rehearse autonomously; count in and record a take.
4. Review, retry, collect more takes if desired; confirm permission to publish to invited audience.
5. Upload pending private media, show confirmation. Local review remains immediately available.
6. After manual approval, add to relay and inform connected clients via WebSockets.
7. Viewing: continuous musical video sequence, prefetch next clip, no expensive pose inference; protected opening and Coconut finale. Optional likes/thumbs up/down affect ranking with guaranteed new/low-exposure airtime. Downvotes should not publicly shame individuals; reporting is separate. Exact ranking and queue lengths TBD.
8. Optional geographic glow map: coarse city/state/country, user editable or omitted, no GPS. Show aggregate locations, Florida origin. No tracking who invited whom, no referral tree.

## Access, privacy, backend
- Intended audience: extended family/friend/colleague network. Unlisted, invitation token, no indexing, no public profiles or default public sharing. Links can be forwarded; explicitly communicate that limitation. Enforce invitation access on media/API/socket, not only robots.txt. Separate curated public portfolio showcase later only with separate consent.
- Anonymous random participant identity in secure persistent cookie; one active submission group per identity, with multiple individual clips/takes as needed. Private management token lets them edit, reorder, replace, delete. Cookie loss/device change cannot be perfectly prevented without accounts.
- IP is rate-limit/abuse signal, NOT unique identity; many colleagues/households share one IP. Avoid invasive fingerprinting and minimize retention. Coarse location optional and not displayed with minors' names or precise details.
- Server-side private pending storage; authenticated admin panel for Dave/manual approve/reject/unpublish, individual or group preview, queue ordering, replacement moderation, report handling. No pending media exposed via public URLs or sockets. Keep approved previous version until replacement approved. File format/size/duration validation, upload quotas, access control, deletion and retention policy. AI moderation optional, manual approval mandatory.
- WebSockets broadcast approved queue changes and status; do not interrupt an active clip. Server is authoritative. Models load only in recording mode.

## Proposed implementation sequence
### Milestone 1 — mobile interaction prototype (first Codex task)
Create a minimal local web app, preferably Vite + TypeScript with a lightweight WebGL renderer. Confirm existing repo conventions before picking stack. Implement landscape front camera, multi-person pose overlay/debug toggle, wrist targets, autonomous orb itinerary, normalized canonical entry/exit, high contrast distant cues, beat-clock placeholder, and adaptive performance telemetry. Provide simulated targets/demo mode for development without camera. Test missed catches, overlapping people, 1–6 participants, resize/mirroring. No backend required yet.
Acceptance: real five-person group can see whose turn it is, catch the orb and watch it visit everyone and exit right smoothly. Test on actual phones; do not call desktop-only performance verified mobile.

### Milestone 2 — deterministic capture and replay
Record silent camera clips and trajectory/event metadata, preview repeatably; validate canonical seam across two clips, independent sun layer, musical synchronization and mobile encoding. Handle MIME/codec differences and upload transcoding strategy.

### Milestone 3 — invitation experience
Add original videos, viewing/recording flows, editable submissions, secure private media, manual moderation/admin, queue and socket updates. Add audience reactions and geographic aggregate features after basic launch is stable. Preserve secret Coconut finale.

## Assets Dave should capture/provide
- Florida family origin (wide landscape, all five visible, consistent framing, clear left-to-right gesture path; Lorence reaches upward first).
- Brooklyn Coconut shot(s) showing window and floor; locked camera/exposure/focus if possible, clean plate without cat, footage of Coconut looking out and naturally walking/stretching/settling in sunlight. Record long takes to allow compositing. Keep cat comfortable.
- Chosen soundtrack/authorized asset or placeholder beat; optional recorded voice cues.

## Open decisions
Exact duration/beat grid, canonical transition coordinates, rendering library/pose backend after benchmark, video recording container/codecs, storage/hosting/deployment, session queue length, reaction ranking, location opt-in, retention period, final poem and email. No production code or media were created during the planning conversation.

## Instruction to Codex
Read this brief first. Use it as source of truth and explicitly distinguish firm constraints from proposed technical choices. Start with milestone 1 only; don't overbuild the backend or request more permissions. Inspect existing repo, propose compact plan, implement and test runnable prototype, document commands and unresolved mobile validation. Avoid making final asset/hosting decisions without evidence or Dave's input.

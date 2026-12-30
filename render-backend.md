# Steal My Sunshine backend on Render

Guests choose or take one photo, optionally crop it, and can add a short holiday story. The staging worker makes a sculpted clay still with GPT Image 2. Guests can approve the still or try one more version before HappyWan animates it. The host reviews the finished clip and sends the payoff link manually.

## Upload intake

[The Render Blueprint](render.yaml) starts the service on the Free plan in preview mode. It listens on port 8080 and serves `/healthz` while durable storage is being set up. GitHub Pages continues to use its built-in preview flow.

The staging invitation uses `PUT /api/pilot` with a personalized invite token. The browser prepares a JPEG from the selected photo. The service accepts up to 32 MB and remembers the submission ID so retries don't create duplicate jobs. Existing MP4 and WebM submissions remain supported by the worker.

Run `npm run dev` to test locally on port 8080. Vite saves local test uploads in `steal-my-sunshine-submissions` under the system temporary directory, outside the web root.

The staging service uses `SUNSHINE_HAPPYWAN_PILOT=1` with `DATABASE_URL`, `FAL_KEY`, `SUNSHINE_PILOT_INVITES` and `SUNSHINE_PILOT_ADMIN_HASH`. Postgres stores the original upload, the provider request ID for the active stage, and the approved result. The intermediate clay still is saved before animation and cleared when the video is ready. The finished photo clip is silent, six seconds, portrait, and 480p. fal media has a requested lifetime of one day. The Pages build points to the worker through `VITE_PILOT_API_ORIGIN`.

## Live staging

Render serves the staging admin at `/admin/`. The browser login uses `admin` and the password set in Render's `SUNSHINE_STAGING_ADMIN_PASSWORD`. Five failed sign-ins trigger a cooldown. The existing local `SUNSHINE_PILOT_ADMIN_TOKEN` authorizes sheet syncs and status checks. Keep `SUNSHINE_STAGING_LINK_SECRET` stable so issued links remain valid.

To refresh recipients, read the latest `Recipients` tab and pipe the range's JSON `{ "values": [...] }` to `node --env-file=.env scripts/sync-staging.mjs`. A sync matches normalized primary email addresses. It updates names and sort order, adds new recipients, and archives rows removed from the sheet. It preserves existing links, sent dates, engagement timestamps, submissions, and review decisions. A changed email becomes a new active record and archives the old record with its history. An optional `sentByEmail` dictionary can seed message times verified in Gmail. The sheet's Sent date and the admin's Mark sent action also populate the initial-email timestamp.

**Undo Mark Sent** clears the visible email status in staging. A sheet refresh preserves that correction until the recipient is marked sent again. Staging status changes do not write back to Google Sheets or change messages in Gmail.

The invite tracks the first link open, entry into the photo screen, and when a valid submission reaches storage. The watch-only link records the choice to skip, and starting the payoff records playback separately. Approval makes the generated clip eligible for the relay and provides the recipient's payoff link for a manually sent email.

The photo flow asks for everyone's face in one image. It favors handmade clay character design in the still and directs the video model to preserve those puppets. The motion prompt asks for visible hand contact at catches and releases and uses the relay seam about 15% down from the top.

The ending checks participation using the invitation code that opened the watch-only relay. It offers the photo link when there is no submission and shows a status message when a clip is processing or awaiting review.

The review screen collects a display name, an optional city, and an optional holiday story. The original story is visible in admin. **Family poem** opens an editor with **Shuffle** and **Save poem**. Save publishes the verse alongside an approved clip. **Poem stems** accepts two-line examples separated by blank lines, with optional `{place}` and `{name}` placeholders. Shuffle avoids repeated lines and four-word phrases. Render can use `OPENAI_API_KEY` and an optional `SUNSHINE_POEM_MODEL` for story-aware drafts. Without that key, Shuffle uses the saved stems and built-in rhymes.

The invite can resume a waiting still by reopening the personalized link. The local and public preview flows use a sample clay still. Guests can check again if a live preview takes longer than the first polling window.

Use **Copy invite link** on a recipient row to copy their seven-character invitation URL. Each code is issued once and survives sheet refreshes. Earlier links still resolve to the same recipient, and personalized payoff links retain their separate delivery tokens.

The `slug` column controls the readable `/user/<slug>` path on GitHub Pages. It identifies the household route. Invitation codes and delivery tokens authorize access. The sync rejects duplicate slugs. Use `node --env-file=.env scripts/sync-staging.mjs --slugs-only` to assign slugs to matching recipients without changing the roster. To publish the paths, pass a JSON array of the sheet’s unique slugs as `SUNSHINE_SLUGS_FILE` when running `npm run build:pages`, then deploy the generated `dist/user` paths with the new site build.

Use the recipient's invitation code in `/preview-email-request/?i=CODE` to preview an email with their working CTA. Replace `CODE` with the seven-character code shown in the invite link. Open `/instructions/?preview=1` to try the photo and thank-you screens without uploading to fal.

On the local dev server, **Send photo** calls `POST /api/preview-submissions`. The request carries neither the photo nor an email address.

### OpenCV and relay administration

With FFmpeg installed, create a local Python environment using `python3 -m venv .venv` and install dependencies with `.venv/bin/pip install -r requirements-opencv.txt`. An alternate Python executable can be set with `SUNSHINE_OPENCV_PYTHON`.

The legacy local OpenCV API can process a recorded yellow prop and add its clip before Coconut. The current invitation uses the photo flow.

Open [the local admin page](http://localhost:8080/admin/) with username `admin`. The dev server generates a password in `steal-my-sunshine-submissions/admin-password` under the system temporary directory. Set `SUNSHINE_ADMIN_PASSWORD` before starting Vite to use your own password. Moves, removals, and restorations persist in local SQLite. Removed clips appear dimmed in admin and can still be previewed there. Restoring a clip returns it to its saved position and reactivates its reveal link. The OpenCV queue, admin page, and processed clips are served by the local backend.

## First mailing

- Import a list of roughly 100 invited recipients, deduplicate it, and create a different opaque invitation link for each address. Keep the address in the database. Send yourself a proof, then try a batch of about ten before sending the rest. Use the existing two email templates and a verified sender domain. [Resend email API](https://resend.com/features/email-api)
- Use separate media and email queues backed by the same Postgres database. Start with one active video job. Keep the rendering provider's request ID and reconcile that job before any paid resubmission. Keep finished clips in a review state until the host approves and publishes the relay. [pg-boss](https://pgboss.io/introduction), [fal queue API](https://fal.ai/docs/documentation/model-apis/inference/queue)
- On publish, enqueue one delivery email per approved household using a unique outbox record. Track provider message IDs, use the same idempotency key on retries, and stop automatic retries for bounced addresses. Resend Free allows 100 sends per day, so stagger the send dates if invitations and deliveries could push the same day over the cap. [Resend pricing](https://resend.com/pricing?product=transactional)

## Planned production services

| Component | Build |
| --- | --- |
| Render Web Service | Node.js and TypeScript API on the same origin as the Vite frontend. Serve the invitation and recording flow, issue upload permissions, check status, and authorize reveal playback. Set `PORT=8080`, listen on `0.0.0.0:$PORT`, and use `/healthz` as the Render health check. |
| Render Background Worker | Node.js in Docker with pinned FFmpeg and ffprobe. Validate and normalize uploads, orchestrate fal.ai jobs, mux source audio, create posters, and deliver notification emails. Run one media job at a time for the initial family rollout. |
| Render Postgres | Keep both services in one Render region and use the internal database URL. Store invitations, submissions, jobs, render attempts, relay manifests, and the email outbox. Start with a Postgres backed queue such as pg-boss so the launch requires three Render services. |
| Private S3 compatible bucket | Store raw clips, processed clips and posters, and the opening and ending assets for the reveal. Use short lived signed URLs for direct uploads, provider reads, and authorized playback. Use the worker's local disk only for temporary processing. |
| External providers | Use fal.ai for video editing and a transactional provider such as Resend for delivery email. Verify the sending domain before the event. |

[Render web services](https://render.com/docs/web-services) · [Background workers](https://render.com/docs/background-workers) · [Render Postgres](https://render.com/docs/postgresql) · [Filesystem behavior](https://render.com/docs/disks)

## From recording to reveal

1. The invite link opens the poem and recording flow. Exchange its opaque token for an HTTP-only session cookie. Ask for the family's display name and city as two short fields, with a preview of the caption that will appear under their clip. Collect explicit consent for video processing and inclusion in the invite-only relay before submitting.
2. `POST /api/uploads` creates the pending submission and signs a direct upload to a unique private object key. Start with a 10 second recording target and a 100 MB upload ceiling. Use an upload policy with a size range, allow the app origin in bucket CORS, and support retrying interrupted uploads.
3. `POST /api/uploads/:id/complete` verifies ownership and object size, then saves the state and queues validation idempotently. `GET /api/submissions/:id` returns that participant's status. The confirmation tells them to watch for the delivery email.
4. The worker validates the container and streams with ffprobe, corrects phone rotation, and analyzes the normalized source for the left entry and right exit. Save the proposed timing before spending any render credits. Once the timing is reliable or confirmed by the host, prepare the model input with a little footage on either side of the handoff and submit it to fal.ai with a versioned prompt. Save the provider request ID and poll through scheduled jobs so a restart can resume the wait. Reconcile an ambiguous submission before retrying a paid request.
5. Analyze the returned render against the source timing. Check for one sun, matching edge crossings and throws, preserved drops and pickups, believable occlusion, and usable light spill. Present the source and render side by side for the host. Restore original audio using the approved source trim, generate a poster, and store the selected clip and its approved timing together. Allow a deliberate paid retry or selection of a fallback clip.
6. The host publishes a versioned manifest with the fixed opening first and Coconut last. Save the manifest and one outbox event per eligible recipient in the same transaction. The worker sends **“It worked! The delivery arrived!”** with a private reveal link. Deduplicate by recipient and manifest version.
7. The emailed link opens `/final?hash=<opaque-token>`. The reveal route exchanges that token for a scoped cookie and redirects to a clean URL. `GET /api/reveal/manifest` requires that session and returns family captions, authorized media URLs, approved handoff cues, and the participant’s clip ID so the player can show their “IT’S YOUR TURN TO SHINE!” highlight. Build the continuous mobile video from the same timing data. Load posters up front and start buffering the next video during playback. Refresh signed URLs as needed on longer relays.

## Handoff timing

### Before the AI edit

The local [timing analyzer](scripts/analyze-handoff.ts) exercises this step against the three prototype recordings. It uses the existing color tracker on FFmpeg frames sampled at 24 fps. Its edge cues are approximate and can be reviewed or overridden before creating a model input. The production worker still needs to persist analysis and render jobs.

1. Decode the rotation corrected footage and use frame presentation timestamps. Measure coordinates in the actual displayed image after any crop or mirror operation. If the recording flow provides timecoded cues or a sun trajectory, use them to narrow the search and verify them against the video.
2. Track the yellow prop across frames. Start with the color and motion signals already used by the browser tracker. Combine them with position continuity and optional wrist proximity when multiple yellow regions are visible. Find candidates on sampled frames, then look at every frame around each crossing. Keep gaps for occluded or offscreen frames.
3. Mark where the prop enters the left edge moving right and leaves the right edge moving right. Require a consistent track over multiple frames to distinguish crossings from a drop, an occlusion, or someone carrying an unrelated yellow object. Save `entryMs`, `exitMs`, an evidence window and confidence for each, and the normalized edge height, direction, and speed when measurable. Record these against the normalized source timeline with an analysis version.
4. Propose `trimInMs` and `trimOutMs` around the two events, initially allowing up to half a second of context on either side when available. If a crossing is missing, confidence is low, or the action cannot fit the model's input limits, keep the full source and send it to manual review before submitting a paid render. The host can adjust the marks against the source frames.

### After the AI edit

- Record the model input offset, then map source cue times into the edited output. Recheck the result around both expected crossings using motion and glow as well as color. Compare evidence frames source to render. Flag a duplicated sun, a missing crossing, or a changed action for review rather than accepting it as a timing correction.
- Compare the sun's visible disk with the approved kitchen HappyWan frame at a similar depth. Allow perspective to change its apparent size relative to the frame. Check its scale against the current holder and judge the halo separately. Require the source composition, including wide framing and original subject placement, to hold throughout. Check that nearby faces and surfaces pick up warmth as the sun passes and return to the source exposure when it moves on. See the [size and composition prompt](prompts/sun-size-continuity.txt) and the [HappyWan relighting prompt](prompts/happy-wan-relighting.txt).
- Store approved `entryMs` and `exitMs` relative to the playable clip, alongside its duration, trim, and render version. Use the outgoing exit and incoming entry to schedule the slide and choose the playable overlap. Align the two edge events where the available footage permits it. Use an explicitly approved cut if one side has no credible crossing, as may be appropriate for the opening or Coconut scene.
- Use the same cues to place transitions and clip markers in the mobile export. Retain source audio through the approved window and use short audio fades at cuts where needed.

## State, access, and cost controls

- Track submissions as `awaiting_upload → queued → analyzing → rendering → needs_review → approved → published`, with a `needs_timing_review` branch before rendering and recoverable failure states. Keep provider attempts and notification attempts as separate records. Store job errors and estimated provider cost against each attempt.
- Use owner-only admin access. Store hashes of invite and reveal tokens, support expiry and revocation, and avoid recording tokens or signed URLs in logs. Keep the reel, cat clip, and later posters out of the public frontend bundle. Apply rate limits and ensure one family cannot fetch another family's submission status.
- Keep the source and edited clip private. Tell participants when footage is sent to the video provider, and disclose the planned retention in the submission flow. Proposed defaults are 30 days for raw uploads, including failed or abandoned takes, and 90 days for approved reveal media. Support manual deletion and confirm provider-side retention before launch.
- Apply a per-event render budget and a per-submission paid-attempt cap. Keep render retry approval with the host and use low cost smoke tests for staging. Render service costs are separate from fal.ai usage, object storage, transfer, and email. Size the worker after timing FFmpeg on representative phone clips. [Render pricing](https://render.com/pricing)
- Put `DATABASE_URL`, bucket credentials, `FAL_KEY`, and the mail API key in Render secret settings for the services that need them. Configure the app origin, sender, upload and retention limits, and fal model as environment settings. Use rights cleared audio for hosted playback under the project brief.

## Build order and launch checks

1. Ship the same-origin landing and recording flow, direct uploads, the status page, and a worker that normalizes clips. Deploy the API, worker, and database to staging once their entry points exist. Capture the setup as a Render Blueprint at that point. [Blueprint reference](https://render.com/docs/blueprint-spec)
2. Hand-label left entry and right exit on the three prototype source clips, plus examples where a crossing is cut off or obscured. Compare the tracker against those marks before connecting it to paid rendering. Use clip 3's floor drop and pickup as a check that the analysis preserves the middle of the action and flags an edit that skips it. Then test a portrait iPhone upload and an Android recording. Confirm that duplicate completion requests and a worker restart yield one render and preserve the original audio.
3. Add manifests and email. Check that an invite cannot fetch the ending before publication, replaying publish sends only one email per recipient, revoked links stop working, and playback can renew URLs while buffering the next clip.

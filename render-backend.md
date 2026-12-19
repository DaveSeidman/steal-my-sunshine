# Steal My Sunshine backend on Render

The backend takes a short family recording, prepares a sun enhanced clip for review, and emails participants when the finished relay is ready. The invitation page shows the poem and opening teaser. The finished relay and Coconut ending become available through the delivery email once the host publishes the chain.

## Services

| Component | Build |
| --- | --- |
| Render Web Service | Node.js and TypeScript API on the same origin as the Vite frontend. Serve the invitation and recording flow, issue upload permissions, check status, and authorize reveal playback. Listen on `0.0.0.0:$PORT` with `/healthz` as the Render health check. |
| Render Background Worker | Node.js in Docker with pinned FFmpeg and ffprobe. Validate and normalize uploads, orchestrate fal.ai jobs, mux source audio, create posters, and deliver notification emails. Run one media job at a time for the initial family rollout. |
| Render Postgres | Keep both services in one Render region and use the internal database URL. Store invitations, submissions, jobs, render attempts, relay manifests, and the email outbox. Start with a Postgres backed queue such as pg-boss so the launch requires three Render services. |
| Private S3 compatible bucket | Store raw clips, processed clips and posters, and the opening and ending assets for the reveal. Use short lived signed URLs for direct uploads, provider reads, and authorized playback. Use the worker's local disk only for temporary processing. |
| External providers | Use fal.ai for video editing and a transactional provider such as Resend for delivery email. Verify the sending domain before the event. |

[Render web services](https://render.com/docs/web-services) · [Background workers](https://render.com/docs/background-workers) · [Render Postgres](https://render.com/docs/postgresql) · [Filesystem behavior](https://render.com/docs/disks)

## From recording to reveal

1. The invite link opens the poem and recording flow. Exchange its opaque token for an HTTP-only session cookie. Ask for the family's display name and city as two short fields, with a preview of the caption that will appear under their clip. Collect explicit consent for video processing and inclusion in the invite-only relay before submitting.
2. `POST /api/uploads` creates the pending submission and signs a direct upload to a unique private object key. Start with a 10 second recording target and a 100 MB upload ceiling. Use an upload policy with a size range, allow the app origin in bucket CORS, and support retrying interrupted uploads.
3. `POST /api/uploads/:id/complete` verifies ownership and object size, then saves the state and queues validation idempotently. `GET /api/submissions/:id` returns that participant's status. The confirmation tells them to watch for the delivery email.
4. The worker validates the actual container and streams with ffprobe, accounts for phone rotation, and normalizes to a model compatible MP4. Submit a short lived URL to fal.ai with the selected model and versioned prompt. Save the provider request ID, then poll through scheduled jobs so a Render restart can resume the wait. Reconcile an ambiguous submission before retrying a paid request.
5. Copy the selected render into private storage, restore the original audio, and generate a poster. Give the host a private review view with source and render side by side. Check for a single sun, preserved throws and drops, believable occlusion, and usable light spill. Allow approval, a deliberate paid retry, or selection of a fallback clip.
6. The host publishes a versioned manifest with the fixed opening first and Coconut last. Save the manifest and one outbox event per eligible recipient in the same transaction. The worker sends **“It worked! The delivery arrived!”** with a private reveal link. Deduplicate by recipient and manifest version.
7. The reveal route exchanges the emailed token for a scoped cookie and redirects to a clean URL. `GET /api/reveal/manifest` requires that session and returns an ordered list of family captions and authorized poster and video URLs. Load posters up front and start buffering the next video during playback. Refresh signed URLs as needed on longer relays.

## State, access, and cost controls

- Track submissions as `awaiting_upload → queued → rendering → needs_review → approved → published`, with recoverable failure states. Keep provider attempts and notification attempts as separate records. Store job errors and estimated provider cost against each attempt.
- Use owner-only admin access. Store hashes of invite and reveal tokens, support expiry and revocation, and avoid recording tokens or signed URLs in logs. Keep the reel, cat clip, and later posters out of the public frontend bundle. Apply rate limits and ensure one family cannot fetch another family's submission status.
- Keep the source and edited clip private. Tell participants when footage is sent to the video provider, and disclose the planned retention in the submission flow. Proposed defaults are 30 days for raw uploads, including failed or abandoned takes, and 90 days for approved reveal media. Support manual deletion and confirm provider-side retention before launch.
- Apply a per-event render budget and a per-submission paid-attempt cap. Keep render retry approval with the host and use low cost smoke tests for staging. Render service costs are separate from fal.ai usage, object storage, transfer, and email. Size the worker after timing FFmpeg on representative phone clips. [Render pricing](https://render.com/pricing)
- Put `DATABASE_URL`, bucket credentials, `FAL_KEY`, and the mail API key in Render secret settings for the services that need them. Configure the app origin, sender, upload and retention limits, and fal model as environment settings. Use rights cleared audio for hosted playback under the project brief.

## Build order and launch checks

1. Ship the same-origin landing and recording flow, direct uploads, the status page, and a worker that normalizes clips. Deploy the API, worker, and database to staging once their entry points exist. Capture the setup as a Render Blueprint at that point. [Blueprint reference](https://render.com/docs/blueprint-spec)
2. Add provider processing and host review. Try a real portrait iPhone upload and an Android recording. Confirm that duplicate completion requests and a worker restart yield one render and preserve the original audio.
3. Add manifests and email. Check that an invite cannot fetch the ending before publication, replaying publish sends only one email per recipient, revoked links stop working, and playback can renew URLs while buffering the next clip.

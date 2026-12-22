# Visitor Journey — Surprise First

The invitation leads with the chance to contribute. The experience builds toward a delayed reveal: first the real-world package-delivery setup, then the unexpected family activity, then the finished chain and its recipient. Visitors can also follow the secondary watch link and see the card without contributing.

## 1. The invitation email

- Subject and opening copy make the request sound like a neighbor asking for a quick vacation package handoff.
- Lead with a small, horizontal looping GIF showing the opening scene and three handoffs. Keep the full chain and Coconut for the reveal.
- Ask the recipient to help with the delivery. Avoid describing the full video project in the email.

## 2. Landing page: the first surprise

- Show the opening poem over a short, muted ping-pong loop from the family beach video.
- Reveal each poem line in sequence, then show one action button.
- Keep every later family clip and the ending hidden on this page. The button should lead into the participation flow, not expose the finished relay.
- The beach scene and invitation reveal that this is a cute family activity rather than a real package request, while preserving the larger surprise.

## 3. Record a handoff

- Give only the instructions needed to participate: get everyone in frame, catch the sunshine, and pass it along.
- Ask for camera access when the visitor chooses to begin.
- Record a short handoff, then let the visitor review or retry before submitting.
- Confirm submission with a restrained message such as: **We have your handoff. Watch your email for the delivery update.** Do not show the other families or the final recipient.

## 4. Wait for the delivery email

After the clip is assembled, send the promised message:

> **It worked! The delivery arrived!**

The email links to a private reveal page. It should not include a thumbnail or text that gives away the completed chain or Coconut.

## 5. Reveal the completed chain: the bigger surprise

- The visitor's contribution appears in sequence with the Seidmans and the other participating families.
- Preserve clip audio so laughter and spontaneous reactions are part of the payoff.
- The final scene reveals that Coconut the cat was the sunshine's special recipient.

## Current prototype versus visitor flow

`relay-preview.html` is a development preview of the complete chain. The visitor-facing landing and recording flow should not link to this preview before submission; the delayed email should open the finished reveal instead.

Use [the request preview](http://127.0.0.1:8080/preview-email-request) and [the response preview](http://127.0.0.1:8080/preview-email-response) to edit the two emails independently. The [instructions page](https://daveseidman.github.io/steal-my-sunshine/instructions/) shows the poem, handoff guide, and camera framing check. The [sample reveal](https://daveseidman.github.io/steal-my-sunshine/final/?hash=sun-4dc77f2a69b3) marks the Smith family’s clip with “IT’S YOUR TURN TO SHINE!” during playback.

The example hash only identifies the staging clip. The final service will issue a private link after the participant’s clip is included in a published chain. Recording, uploads, automatic email delivery, and production access control are still planned.

## Details to decide during implementation

- Exact email subject and how literally the first message should frame the package handoff.
- The landing button wording and whether it goes directly to camera setup or to a brief instruction screen first.
- How the post-submit email is triggered and how its reveal link is kept private.
- Rights-cleared music source and mix level for the final reveal.

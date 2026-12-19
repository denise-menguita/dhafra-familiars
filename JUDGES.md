# Dhafra Familiars | Track 1: Environment

**Can a wildlife game reward someone for staying back?** Try the blurry-photo question below. Moving closer earns nothing. Choosing to crop the photo counts towards the Wildlife steward badge.

## Reproduce the MVP in two minutes

From the repository root, run:

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [the local app](http://127.0.0.1:8000) in a fresh browser profile with internet access for libraries and the privacy policy. No account, database setup or dedicated hardware is needed for this path.

1. Choose **Start exploring**, review the privacy policy and, if you agree, continue as guest. You can decline camera permission.
2. Open **Familiars** and tap a locked card. A clue appears without unlocking the species.
3. Open **Profile → Quests**. Under **Wildlife quiz**, open the blurry-photo question. Select **Step closer** to see the correction. Then choose to crop the existing photo.
4. Refresh, re-enter as guest in the same browser and reopen Quests. Wildlife steward should read **1 / 3** on a fresh profile. Complete all three questions to earn 10 XP.

| Locked card | Feedback before retry | After reload |
|---|---|---|
| ![Habitat clue](proof/clue.png) | ![Correction](proof/feedback.png) | ![Saved answer](proof/saved.png) |

These are Chrome captures at a phone-sized viewport using local project files. The test opened guest screens directly, clicked the actual quiz controls and reloaded browser storage. No progress was prefilled. These images do not demonstrate physical camera detection or cloud sync.

## Test the camera and journal

**Explore → Upload** a clear photograph you already have of a peregrine falcon, Indian crested porcupine, sooty falcon, Indian Ocean humpback dolphin or Indo-Pacific bottlenose dolphin. These are the **five named classes** in [the bundled model](model/metadata.json). The guide contains **20 profiles**, not 20 trained species. The sixth class is a catch-all. No match is guaranteed.

On a match, inspect **Observe responsibly**, save a note and reopen it under **Profile → Notes**. A photo upload records no location or date. Use the live camera to see the automatic place and date. Repeat the same species: it should not earn another discovery. To check cloud persistence, sign in before discovering, then use the same account in a second browser. Expect the note, not the local photo thumbnail.

## How data moves

```mermaid
flowchart TD
  A[Camera or upload] --> B[Browser canvas]
  B --> C[COCO-SSD detection and optional crop]
  C --> D[Species classifier]
  C -->|Live camera only| E[Estimate distance from box and assumed size]
  E --> F[Warning and capture pause]
  D -->|No accepted match| G[Retry guidance]
  D -->|Matched ID| H[Animal profile and care guidance]
  I[animals.json] --> H
  H --> J[Discovery and optional note]
  J --> K[Local thumbnail]
  J -->|Guest| L[Browser storage]
  J -->|Signed in| M[Supabase Auth and row policies]
  M --> N[discoveries: user_id + animal_id + discovered_at]
  M --> O[field_books: user_id + revision + book JSON]
  P[Quizzes and volunteering] --> L
  P --> M
```

## What to inspect

- **Before capture:** [app.js](app.js), functions `tick`, `check` and `setWarn`. A detected animal that appears too close can disable capture. Separate thresholds for triggering and clearing reduce flicker. This is an estimate, not a range sensor or a guarantee of safety. Do not approach wildlife to test it.
- **After capture:** `shoot` and `classifyScores` use the custom model with a 0.70 threshold. MobileNet is a separate fallback if the custom model fails to load. Predictions are suggestions, not verified sightings. No field accuracy claim is made.
- **Learning and privacy:** [journal.js](journal.js), `progressFor` and `storeBook`. XP rewards unique discoveries and learning, not proximity. One editable entry per species records an automatic place name and capture date on live captures only. Location is optional, rounded to about 1 km before a one-off place-name lookup, and coordinates are never stored. Account saves compare revisions to avoid silently overwriting a newer journal. Participation is self-reported, not verified by partner organisations.
- **Storage:** [discoveries schema](supabase.sql) and [private journal schema](field-books.sql). The book holds entries, avatar choice, quiz flags and programme flags. See [setup instructions](README.md) for a separate Supabase installation. Generated illustrations are not evidence of a sighting.

## Repeatable technical check

Run `node smoke.cjs` from the repository root. [The test](smoke.cjs) uses synthetic score vectors, simulated storage and mock accounts. It checks label handling, 20 profile views, journal escaping, progression and stale writes. It does not run inference, validate live database permissions or measure recognition accuracy.

## Check the submitted build

From a fresh checkout, run these commands in order. Neither test writes to Supabase.

```sh
node preflight.cjs
node smoke.cjs
python -m http.server 8000 --bind 127.0.0.1
```

[Preflight](preflight.cjs) checks local files and evidence links, not external services. Smoke tests use synthetic predictions just below, at and above the configured threshold. Passing them does not measure accuracy on photos.

For a static deployment, publish the repository root over HTTPS with the assets and model folders intact. Before sharing the URL:

- Open the URL in a private window. Confirm the cover loads and the guest flow opens without a developer session.
- Deny camera access and try Upload. On a phone, also allow camera access and confirm leaving Explore releases the camera.
- Check that the model weights load in the browser network panel. A working quiz alone does not prove that inference loaded.
- Open the submitted repository link while signed out. Confirm this guide and its three screenshots are visible on the submitted branch.

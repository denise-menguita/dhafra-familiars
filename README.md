# Dhafra Familiars

**[Judges: run the MVP, inspect evidence and see model limits](JUDGES.md)**

Tatweer Hackathon Edition 2 · Track 1: Environment

Dhafra Familiars is a mobile wildlife discovery game inspired by Pokemon Go which aims to encourage users to explore the outdoors and discover the animals in the UAE.

## The problem

A visitor who spots an unfamiliar animal in Al Dhafra may move closer for a photograph without realising how that affects wildlife. Finding a species name is only part of the answer. What should the visitor do next?

## The solution

Dhafra Familiars pairs camera identification with species-specific guidance. Players collect 20 wildlife profiles, record what they noticed and practise conservation decisions. A model match is a suggestion, not a verified sighting. Neither recognition nor the distance warning establishes that an approach is safe.

## Try it in two minutes

1. From the repository root run `python -m http.server 8000 --bind 127.0.0.1` and open http://127.0.0.1:8000. Use HTTPS for a phone deployment. Internet access is needed for external libraries and cloud features.
2. Choose **Start exploring → Continue as guest**. Use **Upload** with an existing wildlife photograph, or use the camera without approaching wildlife. You can decline camera permission and still upload.
3. After a match, read **Observe responsibly**. On a live capture the place and date are filled in automatically. Write a field note and press **Save entry**. Reopen it in Familiars to edit it.
4. In **Profile**, choose a discovered animal as your avatar, revisit notes and answer a quest. Even without a match, try the learning questions and browse the clues in Familiars.
5. Explore [Green Citizens](https://www.ead.gov.ae/en/Join-the-Movement/Communities/Volunteer-with-Us/Green-Citizen) and [Sahim](https://www.ead.gov.ae/en/Join-the-Movement/Communities/Sahim). Mark participation only after taking part. The app does not enrol you or verify attendance.

## Journal and progression

The journal keeps one editable entry per species, not a GPS track. A live capture records the capture date on your device and the place name, such as "Ras Al-Khaimah, Ras Al Khaimah, United Arab Emirates". Otherwise the date shown is the UTC edit date. Live captures request browser location once per shot. The position is rounded to about 1 km and sent once to a place-name service (BigDataCloud) over HTTPS. If that fails and the fix is within about 18 km of a town in a small offline list, that town is used instead. Only the place name is stored; coordinates are never saved. Denied access, a location fix worse than 10 km and photo uploads leave the location blank, and it cannot be typed in. Do not enter exact locations or sensitive information in notes. Resetting discoveries keeps journal entries, which can be deleted separately. Guest records are shared within the current browser profile; they do not migrate on signup.

Level 1 starts at 0 XP. Each 25 XP adds a level up to 10. Each unique discovery earns 10 XP, each completed quest 10 XP and each of the two self-reported programmes 25 XP. Totals are recalculated from current records, so removing a record can lower the level. No points depend on proximity.

## Cloud setup

Existing installation: run **field-books.sql** once in your Supabase SQL Editor. For a new project, run **supabase.sql** first, then **field-books.sql**. Configure cloud.js with the project URL and publishable key only. Configure Auth redirect URLs, email confirmation and delivery before public signup. Never include a service-role key.

The journal, area, avatar, quiz answers and participation flags are private per account under row-level security. They load on sign-in or refresh. Photo thumbnails stay in the browser. If a save conflicts, copy your text and reload before retrying. Without the journal migration, signed-in discoveries remain accessible but journal changes cannot be saved.

Test with two accounts before publishing: save a note, reopen the same account in another browser, then check the second account cannot see the note. Test a denied camera permission and a no-match result as well.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell and library imports |
| `style.css` | Styling, including the too-close warning |
| `app.js` | Screens, accounts, discovery sync, camera, recognition, distance warning |
| `cloud.js` | Supabase project URL and public browser key |
| `supabase.sql` | Private per-user discovery table and RLS policies |
| `animals.json` | The animal database |
| `model/` | Species model and labels |
| `journal.js`, `journal.css` | Journal, location picker, quests and profile |
| `field-books.sql` | Journal database migration |

## How recognition works

1. **COCO-SSD** finds an animal in the camera frame and gives its bounding box (used for cropping and distance).
2. **Species model** names the animal. If `model/model.json` exists, your own model is used. Otherwise MobileNet is used with the `imagenet` labels in `animals.json`.
3. Image recognition runs locally. Signed-in discoveries and field notes are saved in Supabase.

Without a custom model, only animals ImageNet knows work (sand gazelle, red fox, porcupine, flamingo, dugong, and an approximate match for the spiny-tailed lizard). The other 14 animals need a trained model.

## Too-close warning

Phones have no distance sensor for web apps, so distance is **estimated** from how big the animal looks:

`distance = real size x focal length in pixels / animal size in pixels`

- `size` (metres) and `safe` (metres) are set per animal in `animals.json`. The safe distances are game defaults, so replace them with figures from a wildlife authority.
- When the estimate drops below `safe`, a semi-transparent red popup covers the camera and the shutter is disabled.
- The popup stays until the estimate is above `safe x 1.1` on two checks in a row, or no animal has been seen for 3 seconds.
- Tune `CFG` at the top of `app.js` (assumed field of view, check interval, clear margin).
- COCO-SSD can only box birds, cats, dogs, horses, sheep, cows and a few other animals. Reptiles, dugongs and turtles are not boxed, so they get no distance warning until you train a custom detector.
- Add `?demo=1` to the URL to turn the warning off while testing indoors (a photo that fills the frame always counts as too close).

## Add an animal

Add an entry to `animals.json`:

```json
{"id":"oryx","n":"Arabian oryx","e":"🦌","h":[["🏜️","Desert"]],"d":[["🌿","Plants"]],
 "r":"Rare","t":"Description.","w":"Where in Al Dhafra (region or reserve level only).","g":"How to treat it.","i":"Hint while locked.",
 "size":1.6,"safe":30,"imagenet":[]}
```

`id` must match the class name in your trained model. `imagenet` lists lowercase ImageNet label words that should count as this animal (fallback only).

## Animals and rarity

`animals.json` holds 20 animals and their bios. `r` is the rarity tier (Common, Uncommon, Rare, Legendary), shown on each card. Keep `w` at reserve or region level, never exact spots for rare animals. Diet items the PDF marks "(verify)" should be checked against the EAD biodiversity pages. The `size` and `safe` values are game defaults, not official figures.

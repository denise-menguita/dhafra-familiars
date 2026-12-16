# Dhafra Familiars

A mobile wildlife discovery game for the Tatweer Hackathon Edition 2 Track 1: Environment. Inspired by Pokemon Go, Dhafra Familiars encourages users to explore the outdoors and discover the animals in the UAE.

Point your camera at an animal, the app names it, and it joins your Familiars collection with habitat, diet, safe-interaction tips, and more.

## Run it

The camera only works on HTTPS or localhost, and `animals.json` needs a web server.

- **Locally:** `python3 -m http.server 8000` in this folder, then open `http://localhost:8000`.
- **On a phone (GitHub Pages):** push this folder to a repo, then Settings > Pages > deploy from the `main` branch. Open the `https://<user>.github.io/<repo>/` link on the phone.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell and library imports |
| `style.css` | Styling, including the too-close warning |
| `app.js` | Screens, accounts, discovery sync, camera, recognition, distance warning |
| `cloud.js` | Supabase project URL and public browser key |
| `supabase.sql` | Private per-user discovery table and RLS policies |
| `animals.json` | The animal database |
| `model/` | Your trained species model (optional, see `model/README.md`) |

## How recognition works

1. **COCO-SSD** finds an animal in the camera frame and gives its bounding box (used for cropping and distance).
2. **Species model** names the animal. If `model/model.json` exists, your own model is used. Otherwise MobileNet is used with the `imagenet` labels in `animals.json`.
3. Everything runs on the phone. Photos are not uploaded anywhere. Recognition runs entirely on-device. Photos and guest progress are kept in the browser; signed-in discovered animal IDs are saved to Supabase.

Without a custom model, only animals ImageNet knows work (sand gazelle, red fox, porcupine, flamingo, dugong, and an approximate match for the spiny-tailed lizard). The other 14 animals need a trained model. Train a model for the rest (see `model/README.md`).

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

## Cloud account setup

1. Create a Supabase project and execute supabase.sql in SQL Editor.
2. Set the project URL and publishable key in cloud.js. Never use a secret or service-role key in browser code.
3. Set the Authentication Site URL and redirect URLs to the deployed site (and http://localhost:8000 for testing).
4. Register with an email and password; confirm the email when required by the project.
5. Discover an animal, open the game in another browser and log in with the same account to verify the discovered animal appears.

Each signed-in user has their own discoveries. Stored discovery thumbnails stay on the original device for privacy, so another device shows the animal's default icon. Existing device-only accounts are not migrated, and guest discoveries remain separate from cloud accounts. To test sign-up without waiting for verification, the project owner may temporarily disable confirmation for a controlled demo; re-enable it before making signup public.

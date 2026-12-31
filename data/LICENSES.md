# Licenses

Every dataset, model and avatar must be recorded here **before** it is used (see `CLAUDE.md`).
For each one: name, source, license, whether it may be redistributed, and where its files live.

## Avatars

### AvatarSample_A (VRoid sample model): v1 avatar

- **Author:** VRoid Project (pixiv)
- **Source:** VRoid Hub, model 8590256991748008892, VRM 0.0. The download requires a VRoid Hub account.
- **License / usage terms** (VRoid Hub conditions; page terms supplied by the project owner, matching the model's embedded VRM metadata, checked 2026-12-23):
  - Avatar use: allowed, everyone
  - Corporate use: allowed
  - Individual commercial use: allowed
  - Violent acts: allowed
  - Sexual acts: allowed
  - Alterations: allowed
  - Redistribution: allowed
  - Attribution: not required
- **Redistribution allowed:** yes. The `.vrm` is still git-ignored for now (`public/avatars/*.vrm`).
- **Files:** `public/avatars/AvatarSample_A.vrm` (not committed), `public/avatars/AvatarSample_A.face.json` (our own work), `public/landing/mimi.webp` (a picture of the avatar, for the landing page).

## Datasets

### 3D-LEX v1.0 ASL

- **Authors:** Oline Ranum, Gomèr Otterspeer, Jari I. Andersen, Robert G. Belleman, Floris Roelofsen (University of Amsterdam)
- **Source:** OSF project `3wsed` (https://osf.io/3wsed/), "Animation Data" part (`mqzyk`), plus "Body Pose Data" (`p2cth`) and "Handshape Data" (`pxkv8`) for signs whose animation is missing. All parts carry the same license. Paper: "3D-LEX v1.0: 3D Lexicons for American Sign Language and Sign Language of the Netherlands", LREC-COLING 2024 sign language workshop, arXiv 2409.01901.
- **License:** CC BY 4.0, as set on the OSF project and on each of its parts, and as stated in the paper (checked 2026-12-23). The LREC anthology page shows CC BY-NC 4.0; we read that as the license of the paper, not of the data.
- **Redistribution allowed:** yes, including converted clips, with credit and a note of what was changed.
- **Changes we make:** HELLO, NAME and ME (our `IX-1`) rebuilt from raw marker and glove data. All signs retargeted to VRM bone rotations, resampled to 30 fps, trimmed. Left-handed recordings are mirrored (noted in the clip).
- **Files:** raw archive in `data/raw/3dlex/` (not committed). Which signs are used: `tools/signs_3dlex.json`. Converted clips are `public/clips/*.json` with `"source": "3D-LEX"`.

### Not used yet

- **ASL3DWord:** no license found on its project page, and its download link is empty (checked 2026-12-23). Don't use it until the authors confirm the terms.
- **SignAvatars:** access is by request form, for non-commercial research; its paper names CC BY-NC-SA. Needs the project owner to apply.

## Code and model weights for reading signing (part 1)

### MediaPipe Tasks Vision and its hand model

- **Authors:** Google (The MediaPipe Authors)
- **Source:** npm package `@mediapipe/tasks-vision` 1.5.0, and the "HandLandmarker (full)" model, float16, version 1, from https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task (SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`).
- **License:** Apache 2.0, for the package (its `LICENSE` file) and for the model (MediaPipe Hands model card) (checked 2026-12-27).
- **Redistribution allowed:** yes, with the license and notices.
- **Privacy:** the package's README says that images are processed on the device, but that it sends usage metrics to Google, and that the app must get its users' consent where the law requires it. Our page blocks those requests with a Content-Security-Policy.
- **Files:** `public/models/hand_landmarker.task`, unchanged.

### American-Sign-Language-Detection

- **Authors:** Akram ADRANE, Othmane DAOUDI and Yassir HAKKOU, copyright 2024
- **Source:** https://github.com/AkramOM606/American-Sign-Language-Detection
- **License:** MIT, for the repo (checked 2026-12-27). It doesn't name the images its landmark data was made from, so their license is unknown (see Open questions in `PLAN.md`).
- **Redistribution allowed:** yes, with the copyright and license notice.
- **Changes we make:** weights converted to JSON, with the input normalization folded into the first layer. The landmark preparation is ported to TypeScript.
- **Files:** `src/recognize/letterModel.json` (weights) and `src/recognize/letterSamples.json` (sample rows for tests), both written by `tools/export_letter_model.py` with the license text inside, and the ported code in `src/recognize/letterClassifier.ts`. The clone is in `data/raw/asl-detection/` (not committed).

## Drawings

### Fingerspelling chart

- **Author:** unknown. The file only says it was made with Serif DrawPlus.
- **Source:** supplied by the project owner on 2026-12-30 as `signs.svg`. Where it came from is still to be filled in.
- **License:** unknown. **Settle this before the landing page is published.**
- **Redistribution allowed:** unknown
- **Changes we make:** the letters M and I cut out, with a light shape behind the lines (`tools/cut_nav_hands.py`).
- **Files:** `public/landing/signs.svg`, `public/landing/hand-m.svg` and `hand-i.svg`

## Fonts

### Paper Mono

- **Authors:** The Paper Mono Project Authors (Paper Design), based on Geist Mono by Vercel and basement.studio
- **Source:** https://github.com/paper-design/paper-mono, `fonts/webfonts/PaperMono[wght].woff2`
- **License:** SIL Open Font License 1.1 (checked 2026-12-30)
- **Redistribution allowed:** yes, with the copyright and license notice, but the font may not be sold on its own.
- **Files:** `public/fonts/PaperMono.woff2`, unchanged, and its license, `public/fonts/PaperMono-OFL.txt`.

### Oxanium

- **Authors:** The Oxanium Project Authors (https://github.com/sevmeyer/oxanium), copyright 2019
- **Source:** Google Fonts, `Oxanium:wght@200..800`, v21, the Latin subset
- **License:** SIL Open Font License 1.1 (checked 2026-12-30)
- **Redistribution allowed:** yes, with the copyright and license notice, but the font may not be sold on its own.
- **Files:** `public/fonts/Oxanium.woff2`, unchanged, and its license, `public/fonts/Oxanium-OFL.txt`.

### Inter

- **Authors:** The Inter Project Authors (https://github.com/rsms/inter), copyright 2020
- **Source:** Google Fonts, `Inter:wght@100..900`, v21, the Latin subset
- **License:** SIL Open Font License 1.1 (checked 2026-12-30)
- **Redistribution allowed:** yes, with the copyright and license notice, but the font may not be sold on its own.
- **Files:** `public/fonts/Inter.woff2`, unchanged, and its license, `public/fonts/Inter-OFL.txt`.

## Body models

_None used yet._ SMPL-X/MANO model files need registration and have their own non-commercial license.
They stay in `data/raw/` and are never committed.

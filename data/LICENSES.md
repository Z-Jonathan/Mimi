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
- **Files:** `public/avatars/AvatarSample_A.vrm` (not committed), `public/avatars/AvatarSample_A.face.json` (our own work).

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

## Body models

_None used yet._ SMPL-X/MANO model files need registration and have their own non-commercial license.
They stay in `data/raw/` and are never committed.

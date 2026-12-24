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

_None used yet._ Planned: 3D-LEX, ASL3DWord, SignAvatars (see `PLAN.md`, Data sources).

## Body models

_None used yet._ SMPL-X/MANO model files need registration and have their own non-commercial license.
They stay in `data/raw/` and are never committed.

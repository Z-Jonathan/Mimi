# CLAUDE.md

## Project

A web app where a 3D avatar, Mimi, signs replies back to the user in American Sign Language (ASL).
The full app has three parts: (1) read the user's signing from the webcam, (2) have an LLM write a reply, (3) have the avatar sign the reply.
**Current focus: part 2.** Part 3 is built, though its signs still need a fluent signer's review. Until part 1 exists, the user types their message in English.
The avatar signs the LLM's reply, never the user's own message. See `PLAN.md` for milestones.

## Stack

- TypeScript + Vite, browser only
- three.js + `@pixiv/three-vrm` for the avatar (any VRM model)
- Offline Python scripts (`tools/`) for data conversion: SMPL-X → VRM bone rotations
- Two separate LLM calls: one writes the reply in English, the other translates it to ASL gloss

## Rules

### ASL correctness
- ASL is not English. Never map English words straight to signs; always go through ASL gloss.
- Facial grammar (eyebrows, mouth, head movement) is part of the language. Do not drop it to make something work.
- Fingerspell names and words that are missing from the sign dictionary. Never skip a word silently.
- Do not invent or hand-tweak a sign's motion and call it correct. Any sign added or changed is marked `reviewed: false` until a fluent signer checks it.

### Data and licenses
- Record each dataset's name, source and license in `data/LICENSES.md` before using it.
- Never commit raw dataset videos or SMPL-X/MANO model files to the repo; they have their own license terms. Keep them in `data/raw/` (git-ignored).
- sign.mt code is CC BY-NC-SA (non-commercial). Do not copy it in without checking with me first.

### Code
- Keep the pipeline stages separate, joined only by the formats documented in `PLAN.md` (the reply is plain English text, the rest is JSON):
  `message → reply` (`src/reply/`), `text → gloss` (`src/gloss/`), `gloss → motion` (`src/motion/`), `motion → avatar` (`src/avatar/`).
- All joint rotations are quaternions, in VRM humanoid bone names, at 30 fps.
- Small, focused commits. Run `npm run typecheck` and `npm test` before saying a task is done.
- Ask before adding a new dependency.

### When unsure
- If a sign, grammar rule or dataset license is unclear, stop and ask rather than guessing.
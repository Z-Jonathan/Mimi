# CLAUDE.md

## Project

A web app where a 3D avatar, Mimi, signs replies back to the user in American Sign Language (ASL).
The full app has three parts: (1) read the user's signing from the webcam, (2) have an LLM write a reply, (3) have the avatar sign the reply.
**Current focus: part 1.** It starts with static fingerspelling (the letters that don't move), then goes on to whole signs. Parts 2 and 3 are built, though the avatar's signs still need a fluent signer's review. The user can always type their message in English instead.
The avatar signs the LLM's reply, never the user's own message. See `PLAN.md` for milestones.

## Stack

- TypeScript + Vite, browser only
- three.js + `@pixiv/three-vrm` for the avatar (any VRM model)
- Offline Python scripts (`tools/`) for data conversion: SMPL-X → VRM bone rotations
- Two separate LLM calls: one writes the reply in English, the other translates it to ASL gloss
- Part 1: MediaPipe hand landmarks in the browser, plus the letter classifier from [American-Sign-Language-Detection](https://github.com/AkramOM606/American-Sign-Language-Detection) (MIT), ported to TypeScript

## Rules

### ASL correctness
- ASL is not English. Never map English words straight to signs; always go through ASL gloss.
- Facial grammar (eyebrows, mouth, head movement) is part of the language. Do not drop it to make something work.
- Fingerspell names and words that are missing from the sign dictionary. Never skip a word silently.
- Do not invent or hand-tweak a sign's motion and call it correct. Any sign added or changed is marked `reviewed: false` until a fluent signer checks it.

### Reading the user's signing (part 1)
- Never guess. If a letter or sign is unclear, show it as unclear.
- The user sees the recognized text and can correct it. Never send it automatically.
- J and Z move, so never accept them from a single still frame.
- Whole signs are recognized as ASL gloss, then translated to English. Never label a sign as an English word directly.
- Camera video stays in the browser. Never upload or save it.
- Give classifiers unmirrored landmarks. Mirror only the preview.
- Report accuracy on people who weren't in the training data, or say that it wasn't measured.

### Data and licenses
- Record each dataset's name, source and license in `data/LICENSES.md` before using it.
- The same goes for code and model weights taken from other projects. Keep their copyright notice.
- Never commit raw dataset videos or SMPL-X/MANO model files to the repo; they have their own license terms. Keep them in `data/raw/` (git-ignored).
- sign.mt code is CC BY-NC-SA (non-commercial). Do not copy it in without checking with me first.

### Code
- Keep the pipeline stages separate, joined only by the formats documented in `PLAN.md` (the message and the reply are plain English text, the rest is JSON):
  `signing → message` (`src/recognize/`), `message → reply` (`src/reply/`), `text → gloss` (`src/gloss/`), `gloss → motion` (`src/motion/`), `motion → avatar` (`src/avatar/`).
- All avatar joint rotations are quaternions, in VRM humanoid bone names, at 30 fps.
- Small, focused commits. Run `npm run typecheck` and `npm test` before saying a task is done.
- Ask before adding a new dependency.

### When unsure
- If a sign, grammar rule or dataset license is unclear, stop and ask rather than guessing.
# PLAN.md: Replying in ASL (parts 2 and 3)

## Goal

The user types a message in English. An LLM writes a reply, and a VRM avatar in the browser signs that reply in ASL, with hands, body and facial grammar.

The avatar signs the **reply**, never the user's own message. For example:

1. The user types "Do you want coffee?"
2. The LLM replies "Yes, please. I want coffee."
3. The reply is translated to ASL gloss, and the avatar signs it.

## Status

- **Part 3 (sign the reply):** built, milestones 1–8. No clip has been reviewed by a fluent signer yet, so every sign is still `reviewed: false`.
- **Part 2 (write the reply):** built, milestones 9–10. Typed text stands in for part 1. See Open questions for what is still undecided.
- **Part 1 (read the user's signing):** later. Its output will take the place of the typed message.

## Pipeline

```
Part 2                      Part 3
User's message (English)    English reply
        │                         │
        ▼                         ▼
Message → reply ──────────▶ 1. Text → gloss ──▶ 2. Gloss → motion ──▶ 3. Motion → avatar
(LLM, src/reply/)           (LLM, src/gloss/)   (dictionary +         (three.js + three-vrm,
                                                 sequencer,            src/avatar/)
                                                 src/motion/)
```

Part 2 hands part 3 a plain English string. The stages of part 3 talk to each other only through the formats below.

## Formats

### Conventions (all formats)

- **Rotations** are quaternions `[x, y, z, w]`. Each is the bone's **local rotation in three-vrm's normalized humanoid space**, relative to the VRM T-pose (identity = T-pose). This keeps clips independent of the model.
- **Bone names** follow the **VRM 1.0** humanoid spec (e.g. `thumbMetacarpal`, not the 0.x `thumbProximal`). three-vrm maps VRM 0.x models onto these names.
- **Frame rate** is always 30 fps. The `fps` field must be `30`; the loader rejects anything else. The tools resample other rates before export.
- **Missing bones** in a frame hold the rest pose (see Rest pose below).
- **Root:** no hips translation in v1. Spine, chest, neck and head rotations are allowed.

### 1 → 2: Gloss

```json
{
  "signs": [
    { "gloss": "YOU" },
    { "gloss": "WANT" },
    { "gloss": "COFFEE", "en": "coffee" }
  ],
  "face": [{ "type": "yes-no-question", "from": 0, "to": 2 }]
}
```

- One object is one sentence. The sequencer takes a list of them.
- Fingerspelled words use `{ "fs": "JOHN" }` instead of `gloss`.
- `en` (optional) is the English word a sign came from. If the gloss isn't in the dictionary, it gets fingerspelled.
- `face[].from` / `to` are indices into `signs`, **both inclusive**. `fs` entries count as indices.
- `face[].type` is one of the v1 face tags (see Facial grammar).

### Dictionary clip

```json
{
  "gloss": "COFFEE",
  "fps": 30,
  "frames": [{ "rightHand": [0, 0, 0, 1], "rightIndexProximal": [0, 0, 0, 1] }],
  "face": [{ "browInnerUp": 0.0 }],
  "in": 6,
  "out": 48,
  "source": "3D-LEX",
  "sourceId": "coffee_01",
  "reviewed": false,
  "reviewedBy": null,
  "reviewedOn": null,
  "reviewNotes": ""
}
```

- `face` is optional, one entry per frame. It uses **ARKit blendshape names** as the avatar-independent form. The avatar applies these only where its face file maps them (see Facial grammar).
- `in` / `out` mark the first and last frames of the sign itself. The sequencer trims the source's lead-in and lead-out from rest.
- Clips live in `public/clips/<GLOSS>.json`, one per file. `TEST-MOTION` is a player test, not a sign.
- `public/signs.json` lists every sign's gloss (no letters). The converters rewrite it.
- Fingerspelling letters use the same format, with glosses `FS-A` … `FS-Z`. They are written by `tools/make_fingerspelling_clips.py`, which won't overwrite a clip that has a signer's review unless given `--force`.
- Every clip starts with `reviewed: false`. Only a fluent signer's review sets it to `true`, and that review records who reviewed it, when, and any notes.

### 2 → 3: Motion timeline

The sequencer's output, and the only thing the avatar stage reads.

```json
{
  "fps": 30,
  "frames": [{ "rightHand": [0, 0, 0, 1] }],
  "clipFace": [{ "browInnerUp": 0.0 }],
  "faceTags": [{ "type": "yes-no-question", "start": 0, "end": 42 }],
  "segments": [{ "gloss": "YOU", "start": 0, "end": 14, "reviewed": false }]
}
```

- `frames`: full-body pose per frame, after trimming and blending.
- `clipFace`: per-frame ARKit weights carried over from the clips.
- `faceTags`: the gloss `face` ranges, converted to frame ranges (inclusive).
- `segments`: which sign plays where. Used for debugging, the review UI, and flagging unreviewed signs.

### Review file

What a signer exports from the review page (`review.html`). `tools/apply_reviews.py` reads it.

```json
{
  "format": "mimi-review",
  "version": 1,
  "reviewer": "A Signer",
  "fluentSigner": true,
  "clips": [
    { "gloss": "COFFEE", "result": "fail", "notes": "…", "fingerprint": "9f2c…", "reviewedOn": "2026-12-26" }
  ],
  "sentences": [
    { "notation": "HELLO MY NAME fs:JOHN", "result": "pass", "notes": "", "fingerprint": "51ab…", "reviewedOn": "2026-12-26" }
  ]
}
```

- `result` is `pass` or `fail`. A fail needs notes.
- `fingerprint` is a hash of the motion the signer saw (`src/review/fingerprint.ts`). If the clip has changed since, its review is refused.
- A pass sets the clip's `reviewed` to `true`. A fail leaves it `false`. Both fill in `reviewedBy`, `reviewedOn` and `reviewNotes`, so a failed clip is one with a `reviewedBy` but `reviewed: false`.
- Sentence reviews judge joins, timing and facial grammar. They never mark a clip as reviewed. They are kept in `data/sentence_reviews.json`.

### Avatar face mapping: `public/avatars/<name>.face.json`

This file connects the avatar-independent formats to one specific model. Swapping avatars means swapping this file. No code changes.

```json
{
  "avatar": "AvatarSample_A",
  "tags": {
    "yes-no-question": [{ "morph": "Fcl_BRW_Surprised", "weight": 1.0 }],
    "wh-question":     [{ "morph": "Fcl_BRW_Angry", "weight": 0.8 }]
  },
  "arkit": {
    "browInnerUp": [{ "morph": "Fcl_BRW_Surprised", "weight": 0.6 }]
  }
}
```

- Each target is either `{ "morph": <morph target name> }` or `{ "expression": <VRM expression name> }`.
- Prefer brow-only morphs, such as VRoid's `Fcl_BRW_*`. VRM preset expressions like `surprised` also move the eyes and mouth, which can carry unintended meaning. Morph names must be confirmed on the actual model.
- If a tag or ARKit name used in a timeline has no mapping, the app logs a visible warning. It never silently drops it.
- Head movement is **not** in this file. It is bone rotation and works the same on every avatar (see Facial grammar).

## Avatar requirements

- **All 15 finger bones per hand are required.** These are `thumbMetacarpal/Proximal/Distal`, plus `Proximal/Intermediate/Distal` for index, middle, ring and little. A model missing any of them fails to load with an error.
- ARKit blendshapes are **not** required for v1. The face file maps tags to the avatar's own brow and mouth expressions or morphs.
- v1 avatar: a VRoid sample model from VRoid Hub. Its usage terms are recorded in `data/LICENSES.md` before use.
- **Rest pose:** a neutral pose with arms down, defined once in `src/avatar/`. Not the VRM T-pose.

## Facial grammar (v1)

**Draft. Every behavior below must be confirmed by a fluent signer before it counts as correct.**

| Tag | Brows (via face file) | Head (bone rotation, all avatars) |
|---|---|---|
| `yes-no-question` | raised | slightly forward |
| `wh-question` | furrowed | tilted forward |
| `negation` | — | head shake |
| `affirmation` | — | head nod |
| `topic` | raised, held over the topic | slightly back |
| `conditional` | raised during the "if" part | — |

- Brows and head posture ramp in and out over about 150 ms. The ramps fall just outside the tagged signs, so the signs themselves get the full expression.
- Provisional sizes, to be set with a signer: pitch 6° forward (`yes-no-question`), 10° forward (`wh-question`), 5° back (`topic`); shake 12° each way and nod 10° forward, both twice a second. They are in `src/avatar/faceGrammar.ts`.
- Head movement is layered onto the clip's neck and head rotations. "Forward" and "back" are approximated with neck and head pitch.
- Deferred to v2: relative clauses, rhetorical questions, mouth morphemes (MM, CHA, etc.).

## Message → reply (LLM)

- **Entry point:** `writeReply(message): Promise<string>` in `src/reply/writeReply.ts`. It takes and returns plain English text and knows nothing about gloss or motion.
- **Separate from text → gloss:** two LLM calls, one after the other. The reply prompt answers the user. The gloss prompt only translates, and never answers. Either can then be tested and changed on its own.
- **Provider, proxy and key:** the same as text → gloss (below). The proxy needs no change.
- **Prompt:** in `src/reply/prompt.ts`. It asks for replies that:
  - answer as Mimi, in one or two short, plain sentences, with no lists, emoji or formatting;
  - avoid what part 3 still refuses: numbers, "he/she/it/they", and names with accents or punctuation. Rephrase where possible, but never make the reply untrue to avoid a word;
  - don't make up facts the model can't know. It has no live data such as the weather, the time or the news, so it says it doesn't know (see Open questions).
- **Shown on the page:** the English reply appears as text as soon as it arrives, before it is translated. If translating or signing then fails, the reply stays visible next to the error.
- **Errors:** an empty message, a refusal, a cut-off reply or an API failure is shown as an error. Nothing is signed in its place.
- **Cost and delay:** each message makes two API calls, one after the other. The avatar starts signing about 3–4 seconds after the message is sent.
- **Tests** mock the network call. No test hits the real API.

## Text → gloss (LLM)

- **Provider:** Claude API, mid-size model `claude-sonnet-5-5`.
- **One entry point:** `textToGloss(text, dictionary): Promise<Gloss[]>` in `src/gloss/textToGloss.ts`, one `Gloss` per sentence. `dictionary` is the list in `public/signs.json`. It calls the API with `@anthropic-ai/sdk`, pointed at the proxy. Moving to a real backend later changes only this file.
- **Key handling:** a Vite dev-server proxy (`/api/anthropic` → `https://api.anthropic.com`). The proxy adds `x-api-key` from `ANTHROPIC_API_KEY` in `.env`.
  - `.env` is git-ignored.
  - The variable has no `VITE_` prefix, so Vite never exposes it to the browser.
  - The proxy overwrites any key the browser sends.
  - It forwards only `/v1/messages`, and only requests from the app's own page, so other websites can't spend the key.
  - Users never supply their own keys.
- **Limits of the dev proxy:** it only runs under `vite dev`, so a built or previewed app has no text → gloss. Don't run the dev server with `--host` while the proxy is on, or anyone on the network can spend the key.
- **Output:** structured outputs (`output_config.format`) with a JSON schema of the gloss format. The prompt includes the dictionary's gloss list, so the model picks signs that exist and fingerspells the rest.
- **Prompt:** in `src/gloss/prompt.ts`. Its ASL grammar rules are a draft, to be confirmed by a fluent signer.
- **Validation** (runs even on schema-valid output):
  - Every `gloss` is looked up in the dictionary. If it's missing, the validator fingerspells its `en` word.
  - If a gloss has no `en` word or can't be fingerspelled (numbers, `IX-…`, `CL:…`), the validator reports an error. It is never silently dropped.
  - `face` ranges must be in bounds.
  - A `refusal` stop reason is handled as an error.
- **Tests** mock the network call. No test hits the real API.

## Milestones

1. **Setup.**
   - Vite + TypeScript + Vitest, with `npm run typecheck` and `npm test` scripts.
   - `.gitignore`: `node_modules/`, `dist/`, `.env`, `data/raw/`.
   - `data/LICENSES.md`, starting with the VRoid sample model's terms.
   - Load the avatar, check that all finger bones are present, and show it in the neutral rest pose.
   - Stub `public/avatars/<name>.face.json`.
2. **Clip player.**
   - Clip types and a validator (fps = 30, known bone names, unit quaternions).
   - Play one hand-made test clip (`reviewed: false`).
   - Interpolate between 30 fps frames with slerp to match the display rate.
3. **Fingerspelling.**
   - 26 letter clips (`FS-A` … `FS-Z`; J and Z move), hand-made and `reviewed: false`.
   - Spell any word at a set speed, held at a fixed position beside the shoulder.
   - Double letters (bounce or slide, to be confirmed by a signer). Both are built and can be switched in the app; slide is the provisional default.
   - Only A–Z can be spelled. Anything else (digits, spaces, accents, apostrophes) is an error, never skipped.
4. **Data pipeline.**
   - `tools/` is a uv project (`pyproject.toml`) with pinned numpy and scipy. The SMPL-X converter reads the model's `.npz` directly, so smplx and torch aren't needed.
   - Tests: `uv run python -m unittest` in `tools/`.
   - SMPL-X → clip converter. It:
     - maps SMPL-X joints to VRM bones;
     - aligns rest poses per bone;
     - converts axis-angle to quaternions;
     - resamples to 30 fps;
     - handles `flat_hand_mean` for the hand poses.
   - A separate converter for 3D-LEX's mocap format (`import_3dlex.py`, reading its GLB export). Signs are listed in `tools/signs_3dlex.json`.
   - Some 3D-LEX animation files hold no motion (HELLO, NAME, ME, LIKE, GOOD, LEARN, FRIEND, AFTER and others). `rebuild_3dlex.py` recovers signs from the raw markers and gloves, learning from 14 signs by the same signer that have both. Used for HELLO, NAME and ME (imported as `IX-1`). Average error on signs left out of the fit: arms 2–4°, hands about 4°, fingers under 1°. Signs by other performers need their own references.
   - One of 3D-LEX's signers is left-handed. Those signs are mirrored, so every clip is right-handed like the fingerspelling.
   - Import about 20 common signs. Record each license in `data/LICENSES.md` **before** downloading.
   - SMPL-X/MANO model files and raw data stay in `data/raw/`.
5. **Sequencer.**
   - Gloss JSON → motion timeline.
   - Trim each clip to `in`/`out`, blend about 150 ms between signs, and return to the rest pose between sentences.
   - A join that turns an arm a long way takes longer than 150 ms, so that no arm joint exceeds 15° per frame (the recorded signs mostly peak at 4–14°). NAME → J takes about 0.4 s. Provisional, to be checked by a signer.
   - A sign that isn't in the dictionary is an error. `face` tags are also an error until milestone 6, so grammar is never dropped silently.
   - Includes a parser for the demo notation (`HELLO MY NAME fs:JOHN` → gloss JSON) in `src/gloss/`. A period ends a sentence. Lowercase words are refused, so English isn't signed word for word.
6. **Facial grammar.**
   - Turn `face` tags into timeline `faceTags`.
   - The avatar stage applies them through the face file plus the head-movement layer, and applies `clipFace` through the face file's `arkit` section.
   - In the demo notation, a tag wraps the signs it covers, and tags can nest: `topic(COFFEE) yes-no-question(YOU WANT)`.
   - Two brow tags, or a shake and a nod, on the same sign are an error for now (see Open questions).
   - No clip has `face` data yet, so `clipFace` is only covered by tests.
7. **Text → gloss.** `textToGloss()`, the Vite proxy, the prompt, and the validator, as specified above.
8. **Review.**
   - A review page where a signer can play a sign or sentence, slow it down, loop it, and mark pass or fail with notes. The page exports the results as JSON, and a script writes them back into the clips.
   - Signs and letters are played through the sequencer, trimmed as they are in a sentence. Sentences are typed in the demo notation.
   - Reviews are kept in the signer's browser, separately for each name, until they are exported.
   - To apply a review: `uv run apply_reviews.py REVIEW.json` in `tools/`.
   - Recruit reviewers early. Fingerspelling gets reviewed right after milestone 3, not at the end.
9. **Message → reply.**
   - `writeReply()` and its prompt, as specified above, with tests.
   - The API client, model and error messages are shared with `textToGloss()`, in `src/llm/claude.ts`.
10. **Connect it in the app.**
    - The English box becomes the message box: message → reply → gloss → motion → avatar.
    - It no longer translates the typed text directly. The ASL gloss box stays, for testing part 3 on its own.
    - Show the reply, then its gloss, along with the existing "not reviewed by a signer" notes.

**First demo (end of milestone 5):** type `HELLO MY NAME fs:JOHN` and the avatar signs it.

**Part 2 demo (end of milestone 10):** type "Do you want coffee?" and the avatar signs the LLM's answer.

## Data sources

| Dataset | What's in it | Format | Converter |
|---|---|---|---|
| 3D-LEX | 1,000 ASL signs, motion capture with hands and face | Mocap, GLB at 24 fps. Faces are separate CSV files, not imported yet | `import_3dlex.py` |
| ASL3DWord | 103 ASL signs (from SignAvatar) | SMPL-X | Blocked: no license stated, download link empty |
| SignAvatars | 70K sequences, including ASL sentences | SMPL-X, 24 fps | `import_smplx.py`. Access by request form |

- Check each license before use and record it in `data/LICENSES.md`.
- Also check whether converted clips may be **redistributed**. If not, they live in `data/raw/` and are not committed.
- The SMPL-X model files require registration and have their own (non-commercial) license. They stay in `data/raw/` and are never committed.
- SMPL-X describes the face with FLAME expression coefficients, not blendshapes. Clips converted from SMPL-X have no `face` data.

## Known limits

- Looking up signs one by one can't handle the parts of ASL grammar that use space (directional verbs, classifiers).
- Joins between clips may look robotic at first.
- Motion taken from video can have noisy hands.
- Rotation-only retargeting ignores body proportions, so contacts (hand to chin, hand to chest) may miss. A later fix could be IK.
- Without ARKit blendshapes, a sign's own facial expressions only show where the face file can approximate them.
- Message → reply and text → gloss only work under the Vite dev server.
- The dictionary has only 24 signs, so most replies will be largely fingerspelled.

## Decisions

- Prototype, not a commercial product (for now).
- Web: three.js + `@pixiv/three-vrm`, VRM 1.0 conventions.
- Avatar: VRoid sample model, swappable through its face file.
- LLM: Claude API (`claude-sonnet-5-5`) behind a Vite dev proxy. Key in `.env`.
- Approved dependencies: Vitest; `@anthropic-ai/sdk`; Python (uv) with numpy, scipy, smplx, torch.

## Open questions

- **Live data:** the LLM can't answer "How is the weather today?" truthfully without a source. Keep "I don't know" for now, or give it web search or a weather lookup?
- **Conversation memory:** should each message stand alone, or should the LLM see earlier messages, so that follow-ups like "Why?" work? Proposed: each message stands alone in milestone 9, with memory added after.
- **Small dictionary:** should the reply prompt see the sign list and prefer words that have signs? It would mean less fingerspelling but could make replies stilted. Proposed: start without it, then look at real replies.
- **Face tags:** a fluent signer must confirm each tag's brows and head behavior. How do tags combine when they overlap (e.g. `negation` inside a `yes-no-question`)? Proposed: head movements (shake, nod) add on top of head posture, and two posture tags can't overlap in v1. Built this way provisionally; `conditional` counts as a posture tag, because it also sets the brows.
- **Raised brows are hard to see on AvatarSample_A.** Its bangs cover most of the brows and its brow raise is small, so `yes-no-question`, `topic` and `conditional` barely show. Drawing the brows over the hair was tried and looked wrong. Use a model with a clear forehead?
- **Numbers:** ASL numbers aren't fingerspelled. How do we handle numbers in replies before we have number signs?
- **Gloss naming:** which convention do we use for dictionary glosses (e.g. ASL-LEX or ASLLRP style)? Each dataset needs a mapping to it.
- **NAME:** the rebuilt fingers are within about 1 cm of each other, so which hand lies on top isn't certain. A signer should check it.
- **IX-3 (he, she, it, they):** 3D-LEX has no recording of it. Its THERE points only about 11° away from its YOU, so it would read as "you". Until there is a source, a reply that needs `IX-3` is refused with an error. A signer should also say where IX-3 should point when the person isn't present.
- **NO:** 3D-LEX's `no` recording (both hands over the mouth) doesn't look like the sign NO, so it isn't imported. A signer should say what it is.
- **TOMORROW:** 3D-LEX's recording has the middle finger straight and the little finger loose. The importer curls both towards their neighbours (`curl` in `signs_3dlex.json`). A signer should check the handshape.
- **Fingerspelling speed:** what default letters-per-second rate, to be set with a signer. Provisional: 2.
- **Names with accents or punctuation** (José, O'Brien): how should they be fingerspelled? They are refused for now.

## Later

- Generative sign motion (SignAvatar, SOKE)
- A real backend for the LLM calls
- An avatar with ARKit blendshapes for full facial grammar
- Part 1: recognize the user's signing from the webcam and pass it to part 2 in place of the typed message

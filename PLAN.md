# PLAN.md: Talking with Mimi in ASL

## Goal

The user signs to the webcam in ASL, and the app turns the signing into English text. An LLM writes a reply, and a VRM avatar in the browser signs that reply in ASL, with hands, body and facial grammar.

Reading the signing (part 1) is built in two steps: fingerspelling first, then whole signs. The message can always be typed instead.

The avatar signs the **reply**, never the user's own message. For example:

1. The user signs (or types) "Do you want coffee?"
2. The LLM replies "Yes, please. I want coffee."
3. The reply is translated to ASL gloss, and the avatar signs it.

## Status

- **Part 3 (sign the reply):** built, milestones 1–8. No clip has been reviewed by a fluent signer yet, so every sign is still `reviewed: false`.
- **Part 2 (write the reply):** built, milestones 9–10. See Open questions for what is still undecided.
- **Part 1 (read the user's signing):** current focus, fingerspelling only (milestones 11–14). **Whole signs (milestones 15–16) are on hold** until fingerspelling works well with real people. The camera and hand tracking are built and checked on a real webcam (milestone 11). The page shows the letter being signed (milestone 12), but this hasn't been tested with people yet, and R and U can't be read (see Findings). Letters held still go into the message box (milestone 13), checked with sample landmarks but not yet with a person signing. J and Z are read from the fingertip's path (milestone 14), checked only with made-up paths and the avatar's own unreviewed J and Z.

## Pipeline

```
Part 1 (src/recognize/)
Webcam ──▶ Hand landmarks ──▶ Letters (later: signs) ──▶ User's message (English), which the user can edit
           (MediaPipe)        (classifier)                         │
                                                                   ▼
                                                                 Part 2

Part 2                      Part 3
User's message (English)    English reply
        │                         │
        ▼                         ▼
Message → reply ──────────▶ 1. Text → gloss ──▶ 2. Gloss → motion ──▶ 3. Motion → avatar
(LLM, src/reply/)           (LLM, src/gloss/)   (dictionary +         (three.js + three-vrm,
                                                 sequencer,            src/avatar/)
                                                 src/motion/)
```

Part 1 hands part 2 a plain English string, and part 2 hands part 3 another. The stages of part 3 talk to each other only through the formats below.

## Formats

### Conventions (all formats)

- **Rotations** are quaternions `[x, y, z, w]`. Each is the bone's **local rotation in three-vrm's normalized humanoid space**, relative to the VRM T-pose (identity = T-pose). This keeps clips independent of the model.
- **Bone names** follow the **VRM 1.0** humanoid spec (e.g. `thumbMetacarpal`, not the 0.x `thumbProximal`). three-vrm maps VRM 0.x models onto these names.
- **Frame rate** is always 30 fps. The `fps` field must be `30`; the loader rejects anything else. The tools resample other rates before export.
- **Missing bones** in a frame hold the rest pose (see Rest pose below).
- **Root:** no hips translation in v1. Spine, chest, neck and head rotations are allowed.

### Part 1: Hand landmarks

What the camera step produces for each video frame, and the only thing the letter classifier reads.

```json
{
  "time": 1234.5,
  "width": 1280,
  "height": 720,
  "hands": [{ "side": "right", "score": 0.98, "points": [[0.51, 0.82, 0.0]] }]
}
```

- `time` is in milliseconds. Frames arrive at the camera's rate, not at 30 fps; the 30 fps rule is for motion.
- `points` has exactly 21 entries, in MediaPipe's order (0 is the wrist). `x` and `y` are fractions of the image size, from the **unmirrored** camera image. `z` is relative depth.
- `side` is the signer's own hand, not the side of the screen.
- `hands` is empty when no hand is seen.

### Part 1: Letters

One classifier result per frame. The spelling step reads these, together with the frame's hand landmarks, and writes the message.

```json
{ "time": 1234.5, "letter": "A", "confidence": 0.97 }
```

- `letter` is `null` when there is no hand, when there are two (we can't know which one is spelling), when the classifier isn't sure enough, or when its answer is J or Z. It never guesses. J and Z come from a separate step that follows the fingertip (see J and Z).
- `confidence` is the classifier's score for its best answer, even if that wasn't accepted. It is 0 if there wasn't exactly one hand.

The format for recognized signs is decided in milestone 15.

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

### Landing page hand: letter poses

`src/hand/letters.ts`, all 26 letters. This is separate from the pipeline: the avatar doesn't use it, and it doesn't read the avatar's clips.

- **Pose:** joint angles in degrees (three bends and a spread per finger, five angles for the thumb), the wrist's twist, pitch and tilt, and the wrist's position in palm lengths. They are turned into quaternions, and the 21 points (MediaPipe's order) are worked out from fixed bone lengths.
- **View:** a right hand, seen by someone facing the signer. All zero is fingers up, palm to the viewer.
- **J and Z** also have a `path`: where the fingertip goes and how the wrist turns on the way.
- **`reviewed`** starts as `false`. Only a fluent signer's approval changes it. The export of `hand-review.html` always says `false`.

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

## Signing → message: fingerspelling

- **Entry point:** `src/recognize/`. It outputs plain English text and knows nothing about replies, gloss or motion.
- **Runs in the browser.** Camera video never leaves the user's machine and is never saved. The hand model and its WebAssembly files are served by the app, not by a CDN.
- **No metrics are sent to Google.** MediaPipe's web package sends usage metrics (not images) and has no setting to turn that off. A Content-Security-Policy in `app.html` lets the page connect only to the app itself, which blocks them. Any new outside service the page calls must be added there on purpose.
- **The camera is opt-in:** a button turns it on and off, and the page shows when it is on. If the camera is refused or missing, the app says so and typing still works.

### What we take from American-Sign-Language-Detection

Source: [AkramOM606/American-Sign-Language-Detection](https://github.com/AkramOM606/American-Sign-Language-Detection), MIT license, checked 2026-12-27. It is a Python desktop app (OpenCV, MediaPipe, TensorFlow), so it can't run in the browser as it is.

| Their part | What we do |
|---|---|
| Trained classifier: 42 inputs, layers of 128, 64 and 32, 26 letters, about 17K parameters | Use their trained weights. A script in `tools/` exports them to JSON. The network is small enough to run in plain TypeScript, without TensorFlow.js |
| Preparing the landmarks (`pre_process_landmark`) | Port to TypeScript exactly |
| Hand tracking (MediaPipe in Python) | Replace with MediaPipe's web version, which gives the same 21 points |
| Landmark data (`keypoint.csv`, 36,402 rows) | Test our port against it, and retrain on it if needed |
| `app.py` (OpenCV window) | Not used |

### Findings that shape the port

Measured on their data, most of which the model was trained on, so real use will be worse:

- **Accuracy:** 86% in their notebook, on a random split of the images. The data doesn't say who signed what, so there is no score for new people.
- **Weak letters:** U is right only 59% of the time and is mostly read as R. L, D and Q are under 80% (hand upright).
- **Confidence helps:** above 0.9 confidence it is right 99% of the time, but that covers only half of the images. So we wait for a sure answer over several frames.
- **Mirroring matters:** accuracy on upright hands falls from 88% to 77% if the image is mirrored. The classifier gets unmirrored landmarks, and only the preview is mirrored. For a left hand, `x` is flipped first, so that it looks like a right hand.
- **Image shape matters:** `x` and `y` must be scaled to pixels before preparing them, or the hand is stretched.
- **J and Z need motion.** The model gives them from a single still frame, which can't be right. Its J and Z answers are not accepted; see J and Z below.
- **Upside-down hands:** about a third of the rows have the hand upside down, because the authors also added vertically flipped copies. Dropping them is the first thing to try if we retrain.
- **Bad row:** row 35,522 is two rows run together. Skip it, and log that it was skipped.
- **R and U can't be read at a 0.9 limit.** Measured on the quarter of the images their notebook held out (hand upright), our port accepts the right letter this often:

  | Accepted | Letters |
  |---|---|
  | 75% or more | B, H, I, W, X, Y |
  | 40–74% | A, C, E, F, G, L, O, P |
  | 10–39% | D, K, M, N, Q, S, T, V |
  | Never | R, U |

  Over the 24 letters, 48% of images are accepted and right, 0.5% are accepted and wrong, and the rest are unclear. A lower limit doesn't fix U: even at 0.5 it is accepted 2% of the time. At 0.7, 68% are right and 2.1% wrong.
- **These scores are flattering.** The images are in runs that look nearly the same, and a random split puts neighbours on both sides. We trained a network of the same size on the upright rows as a trial (not in the repo). It scored 95% on a random split, but only 62–79% when a whole block of each letter was held out. So retraining on this data may help U, but it won't show how well new people are read. That needs new recordings.
- **Unknown image source:** the MIT license covers the repo, but it doesn't say which images the landmarks came from (see Open questions).

### From letters to a message

Built in `src/recognize/speller.ts`. Every time and distance below is provisional, to be set by testing with real signers.

- A letter counts once it has been held still for 0.5 seconds with enough confidence. Unclear images of up to 0.1 seconds don't break a hold.
- Moving on to another letter needs no pause between them.
- **Double letters:** the same letter counts again only after the hand has moved, by sliding, bouncing, or letting go and making the letter again. A long hold is never a double letter, and neither is a hold that is unclear for a while. "Moved" means that the 21 points moved by a quarter of a palm length on average within 0.2 seconds, so slow drifting doesn't count. No letter is accepted while the hand is moving.
- One second with no hand in view ends the word. The space is added when the next word starts. A "Space" button does the same by hand.
- **Delete is a button**, not a gesture: we have no confirmed sign for it. After a delete, the next letter continues the same word, even after a pause, because the user is correcting it.
- With two hands in view nothing is read, and the word doesn't end.
- Spelling replaces the example text and a message that was already sent. Otherwise it adds to the end of what is in the box.
- The page shows the current letter with its confidence, and the text so far. An unclear hand is shown as unclear, never silently skipped.
- The text goes into the message box, where the user can correct it. **It is never sent automatically**, because a wrong letter would change the question.

### J and Z

Built in `src/recognize/movingLetters.ts`, without a trained model: we have no recordings of people drawing these letters. Every limit is provisional, and accuracy on real people hasn't been measured.

- **Handshape:** J needs only the little finger out, and starts from an I that the classifier accepts. Z needs only the index finger out. This is worked out from the landmarks, with depth, because the finger can point at the camera. On the repo's upright rows (without depth), it holds for 93% of I, 83% of J and 87% of Z. It also holds for other pointing letters (D, G, L, X, Y), so the path has to decide.
- **Path:** the fingertip's path is compared with a printed J or Z in a few proportions, as the signer sees it. It must be at least half a palm long and take at most 3 seconds. It isn't corrected for tilt: a Z tilted by 20° is refused. A J must also bend and end to the side.
- **End:** the letter counts when the fingertip has been still for 0.25 seconds, or when the hand goes on to another handshape or out of view. The hand may first move to where the letter starts, so ZZ is two Zs with a short stop after each.
- **Not clear means not added.** A path that doesn't fit adds nothing.
- While a letter is being drawn, no still letter is accepted. A finished J that is still held isn't also an I.
- An I that is held for half a second before a J is added as I. The page says to draw J without holding it first.
- **Left hands** are read mirrored, for both letters (see Open questions).

## Signing → message: whole signs

A direction, not yet a spec. Milestone 15 settles the details before any code is written.

- Signs move, use both hands, and depend on where they are made and on the face. The letter classifier can't be extended to them. They need landmarks for hands, body and face over time, and a new model.
- The recognizer outputs **ASL gloss**, not English words. A separate LLM call then turns the gloss into English. It only translates and never answers.
- Facial grammar matters here too: without the eyebrows, `YOU WANT COFFEE` could be a statement or a question. If the app can't read it, it asks the user instead of guessing.
- Fingerspelling keeps working for names and unknown signs.
- The first version reads one sign at a time, with a pause between signs. Continuous signing is a much harder problem, and is left for later.

### Dataset options (checked 2026-12-29; none is approved or downloaded)

| Option | What's in it | Size | Terms | Our 24 signs |
|---|---|---|---|---|
| **A. Google Isolated Sign Language Recognition** ([Kaggle](https://www.kaggle.com/competitions/asl-signs/rules)) | 250 signs, about 94K sequences, already MediaPipe Holistic landmarks (hands, body, face). Signer IDs included | 56 GB | Any purpose, including commercial, with credit (CC BY 4.0). **The data may not be passed on**, not even converted samples. Needs a Kaggle account that accepts the rules | 14 (same signs as C, see below) |
| **B. Its rerun test set** ([Kaggle](https://www.kaggle.com/datasets/sohier/461054610546105/)) | About 39K labelled sequences of the same signs, same form | 20 GB | CC0, so it may be redistributed. Linked from A's official data page | 14 |
| **C. PopSign ASL v1.0** ([Georgia Tech](https://signdata.cc.gatech.edu/view/datasets/popsign_v1_0/index.html)) | 250 signs, 47 signers, about 200K videos, split by signer | 1.1 TB; about 57 GB for our 14 signs | CC BY 4.0, open download, may be redistributed. Shows faces | 14 |
| **D. ASL Citizen** ([Microsoft](https://www.microsoft.com/en-us/research/project/asl-citizen/dataset-license/)) | About 2,700 signs, 84K videos, split by signer | Not checked | Non-commercial research only, no redistribution, personal data destroyed afterwards. Whether trained weights may be shared isn't stated | Not checked |
| **E. Sem-Lex** ([GitHub](https://github.com/leekezar/SemLex)) | 3,149 signs, 91K videos, 41 deaf signers, aligned with ASL-LEX | Not checked | CC BY-NC-SA 4.0 according to its paper and a catalogue. Its own terms form wasn't read | Not checked |

- **The signs are the main problem with A, B and C.** The words come from a children's vocabulary list. Their labels cover DRINK, HAPPY, HELLO, MOTHER (`mom`), MY (`minemy`), NOT, PLEASE, SEE, TOMORROW, WATER, WHERE, WHO, WHY and YES. They don't have COFFEE, HELP, IX-1, KNOW, NAME, SORRY, UNDERSTAND, WANT, YOU or YOUR, so `YOU WANT COFFEE` can't be read from them. The list was read from PopSign's file listing. That A and B use the same list still has to be confirmed from their label file.
- **Labels are English words, not glosses.** Each needs a gloss, checked by a signer. `minemy` may cover more than one sign. PopSign's authors also kept only one variant of each sign in the main set.
- **PopSign's authors say it isn't suited to sign → English translation or continuous signing.** We would only recognize single signs and leave translation to the LLM, but this limits what we can promise.
- **What accuracy to expect:** the competition's winner scored 89% over the 250 signs, and PopSign's own baseline 84% on signers it hadn't seen. Whether the competition's test signers were all new isn't confirmed. Our own number has to come from held-out signers.
- **A trained model already exists.** The winner's code is [MIT](https://github.com/hoyso48/Google---Isolated-Sign-Language-Recognition-1st-place-solution), and a [copy of the model](https://huggingface.co/sign/kaggle-asl-signs-1st-place) (11 MB, TensorFlow Lite) is also marked MIT. It uses the hands, lips, eyes and nose, so the page would need body and face landmarks as well. Running it needs a new dependency or a port to TypeScript.
- **Facial grammar isn't in any of these.** They are single signs, so questions and negation still have to be asked of the user.

**Proposed:** train on A and test on B, with signers kept apart. A's rules allow use in the app; reading them, trained weights aren't "Competition Data", but that is our reading and not legal advice. Before training, try the winner's model on a webcam to see whether 250-sign recognition is good enough here. For the ten missing signs, either record our own with signers who agree to it, or keep fingerspelling and typing them. D and E would only do if the app stays non-commercial.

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

11. **Camera and hand landmarks.**
    - Add the repo, MediaPipe and its hand model to `data/LICENSES.md` first.
    - Camera button, mirrored preview with the landmarks drawn on it, and clear errors.
    - Output the hand landmarks format above. `side` was right for all seven hands in four of Google's test photos, played through a stand-in camera, and for both hands on a real webcam.
    - Tracking runs on the main thread. The avatar kept its 30 fps with two hands in view on the development Mac. If slower machines stutter, move it to a web worker.
12. **Static letters (24, without J and Z).**
    - `tools/` script that exports the repo's weights to JSON, with the repo's copyright notice kept.
    - TypeScript port of the landmark preparation and the classifier. Tests check it against the original model's outputs on sample rows.
    - Show the live letter and its confidence. The limit is 0.9 for now (`MIN_CONFIDENCE` in `src/recognize/letterClassifier.ts`).
    - Built up to here. Our port agrees with their app's model on the best letter for 99.3% of their rows; theirs is rounded to 8 bits, ours isn't.
    - Still to do: test live, with at least two people and with both hands. Record the accuracy per letter here. If letters are too weak to use, retrain on the repo's landmarks or on newly recorded ones.
13. **Letters → message.**
    - Hold, release, double letters, spaces, and delete, as specified above.
    - Put the text in the message box, to be corrected and sent by the user.
    - Built. Checked in the page by replacing the hand tracker's output with sample landmarks: COFFEE, a second word, delete and space all work.
    - Still to do: spell a word to a real webcam, and set the hold time and movement limits with signers.
14. **J and Z.**
    - Recognize them from the path of the fingertip over time (J starts from the I handshape), as specified above.
    - Built. JAZZ was spelled in the page with the avatar's finger joints in place of the hand tracker's output. That motion is ours and unreviewed, so it shows that the code works, not that people's J and Z are read.
    - Still to do: test with signers on a real webcam, set the limits, and record the accuracy here.
15. **Whole signs: data and model.** *On hold since 2026-12-29.*
    - To pick this up again: start from "Dataset options" above. No dataset is approved or downloaded. Still to decide: whether the app may ever be commercial, how to cover the ten signs the data lacks, and whether to try the competition winner's model first.
    - Choose the dataset, sign list and model, and write the spec and formats here. Get the project owner's approval, then record the license **before** downloading.
    - Start with a small set of signs, including the 24 the avatar knows where the data has them.
    - Train offline in `tools/`, and test on signers who weren't in the training data.
16. **Whole signs in the app.** *On hold, after milestone 15.*
    - Signs → gloss → English → message box, mixed with fingerspelling.
17. **Fingerspelling hand on the landing page.**
    - A 3D hand spells HELLO, then any name of up to 16 letters. Accents are dropped, spaces and hyphens are short pauses, apostrophes are ignored, and anything else gets a message. The name never leaves the page.
    - Timing is provisional: 0.6 s per letter and 0.25 s between letters. A repeated letter slides to the side, and J and Z are drawn again.
    - With reduced motion, the hand steps between still letters, and an arrow shows the path of J and Z.
    - `hand-review.html` shows and edits the poses under `npm run dev`. It is not built.
    - Built. The camera's own readers recognize 18 of the 24 still letters, and J and Z. They don't read N, P, Q, S, T and U. This only catches badly wrong shapes.
    - Still to do: review by a fluent signer, and a test on real phones.

**First demo (end of milestone 5):** type `HELLO MY NAME fs:JOHN` and the avatar signs it.

**Part 2 demo (end of milestone 10):** type "Do you want coffee?" and the avatar signs the LLM's answer.

**Part 1 demo (end of milestone 13):** fingerspell a word such as `COFFEE` to the webcam, send it, and the avatar signs the LLM's reply.

## Data sources

For the avatar's motion (part 3). Part 1's sources are in the two "Signing → message" sections.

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

- Until milestone 16 the user can only fingerspell, letter by letter. That isn't how people normally sign.
- MediaPipe loses accuracy when fingers hide each other, so closed-hand letters (A, E, M, N, S, T) may be mixed up. Its authors also say it isn't meant for hands with gloves, jewelry or tattoos.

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
- Part 1 runs in the browser: fingerspelling first, using the classifier from AkramOM606/American-Sign-Language-Detection, then whole signs.
- Approved dependencies: Vitest; `@mediapipe/tasks-vision` (hand landmarks); `@anthropic-ai/sdk`; Python (uv) with numpy, scipy, smplx, torch.

## Open questions

- **Source of the fingerspelling images:** the repo doesn't name the image dataset behind its landmarks. Proposed: fine for a prototype, but ask the authors before any public release, or retrain on our own recordings.
- **Who tests part 1?** Fluent signers should judge whether the letters are read correctly, and whether the hold time feels natural. They should also check that a natural double letter moves the hand enough to be noticed, and that ordinary spelling doesn't double letters by mistake.

- **J and Z from left-handed signers:** we expect both letters mirrored. Is that right for Z, or do some left-handed signers draw it the same way round as right-handed ones? Those would not be read now.
- **How do signers draw J and Z in ordinary spelling?** The paths we accept follow the printed letters. A signer should say how small, fast or loose they may be, and how a double Z is made.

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
- **The landing page's handshapes:** a signer should check all 26, and first P and Q (how far the hand tips down), M, N, T and S (where the thumb is), G and H (seen from the back of the hand), and how J and a doubled letter move.
- **Fingerspelling speed:** what default letters-per-second rate, to be set with a signer. Provisional: 2.
- **Names with accents or punctuation** (José, O'Brien): how should they be fingerspelled? The app refuses them for now. The landing page drops accents and apostrophes, provisionally.

## Later

- Generative sign motion (SignAvatar, SOKE)
- A real backend for the LLM calls
- An avatar with ARKit blendshapes for full facial grammar
- Continuous signing: reading whole sentences without pauses between signs

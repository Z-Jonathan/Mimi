import { DEFAULT_AVATAR, Stage } from '../avatar/stage';
import { parseNotation } from '../gloss/parseNotation';
import type { Gloss } from '../gloss/gloss';
import type { Clip } from '../motion/clip';
import { letterGloss } from '../motion/fingerspell';
import { loadClips, loadSentenceClips, loadSignList } from '../motion/loadClip';
import { sequence } from '../motion/sequencer';
import { segmentAt, type Timeline } from '../motion/timeline';
import { fingerprint } from './fingerprint';
import {
  buildReviewFile,
  emptyDrafts,
  refreshDraft,
  today,
  undecided,
  type Draft,
  type Drafts,
  type Result,
} from './review';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
/** Always listed. The signer can add more. */
const SENTENCES = ['HELLO MY NAME fs:JOHN', 'yes-no-question(YOU WANT COFFEE)'];
const REVIEWER_KEY = 'mimi-reviewer';
/** Each reviewer has their own drafts, so two signers sharing a browser don't mix. */
const draftsKey = (reviewer: string) => `mimi-review:${reviewer}`;

interface Item {
  kind: keyof Drafts;
  /** The gloss or notation: the key of its draft. */
  key: string;
  label: string;
  timeline: Timeline;
  fingerprint: string;
  /** Clips only. */
  clip?: Clip;
  button: HTMLButtonElement;
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const reviewerInput = el<HTMLInputElement>('reviewer');
const fluentBox = el<HTMLInputElement>('fluent');
const verdict = el<HTMLFieldSetElement>('verdict');
const notesInput = el<HTMLTextAreaElement>('notes');
const passButton = el<HTMLButtonElement>('pass');
const failButton = el<HTMLButtonElement>('fail');
const pauseButton = el<HTMLButtonElement>('pause');
const speedSelect = el<HTMLSelectElement>('speed');
const loopBox = el<HTMLInputElement>('loop');
const messageEl = el('message');

const items: Item[] = [];
let current: Item | undefined;
let paused = false;
let drafts: Drafts = emptyDrafts();

const stage = new Stage(el<HTMLCanvasElement>('app'), () => {
  const segment = current && segmentAt(current.timeline, stage.frame);
  el('current').textContent = segment?.gloss.replace(/^FS-/, '') ?? '';
}, { transparent: true });

function say(message: string, kind: 'info' | 'error' = 'info'): void {
  messageEl.textContent = message;
  messageEl.classList.toggle('error', kind === 'error');
}

const sayError = (err: unknown) => say(err instanceof Error ? err.message : String(err), 'error');

const reviewer = () => reviewerInput.value.trim();
const draftOf = (item: Item): Draft | undefined =>
  Object.hasOwn(drafts[item.kind], item.key) ? drafts[item.kind][item.key] : undefined;

// --- Playback

function setPaused(next: boolean): void {
  paused = next;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  stage.speed = paused ? 0 : Number(speedSelect.value);
}

function play(): void {
  if (!current) return;
  setPaused(false);
  stage.play(current.timeline, { loop: loopBox.checked });
}

// --- Showing items

/** What the clip itself records, from reviews that have been applied. */
function recorded({ clip }: Item): Result | null {
  if (!clip?.reviewedBy) return null;
  return clip.reviewed ? 'pass' : 'fail';
}

function showMark(item: Item): void {
  const draft = draftOf(item);
  const result = draft?.result ?? recorded(item);
  const mark = document.createElement('span');
  mark.className = `mark ${result ?? ''}`;
  mark.textContent = result === 'pass' ? '✓' : result === 'fail' ? '✗' : draft?.notes.trim() ? '…' : '';
  if (result) mark.setAttribute('aria-label', result === 'pass' ? 'passed' : 'failed');
  item.button.replaceChildren(item.label, mark);
  item.button.setAttribute('aria-current', String(item === current));
}

function aboutText({ timeline, clip }: Item): string {
  const lines: string[] = [];
  if (clip) {
    lines.push(`From ${clip.source} (${clip.sourceId}).`);
    lines.push(
      clip.reviewedBy
        ? `${clip.reviewed ? 'Passed' : 'Failed'} by ${clip.reviewedBy} on ${clip.reviewedOn}.`
        : 'Not reviewed by a signer.',
    );
    if (clip.reviewNotes) lines.push(clip.reviewNotes);
  } else {
    lines.push('Judge the joins, the timing and the facial grammar. Review the single signs on their own.');
    const tags = [...new Set(timeline.faceTags.map((t) => t.type))];
    if (tags.length > 0) lines.push(`Facial grammar used here (a draft): ${tags.join(', ')}.`);
  }
  return [...lines, ...stage.faceWarnings(timeline)].join('\n');
}

/** Brings everything but the playback in line with the drafts and the current item. */
function render(): void {
  items.forEach(showMark);
  verdict.disabled = !current || reviewer() === '' || !fluentBox.checked;
  const draft = current && draftOf(current);
  if (notesInput.value !== (draft?.notes ?? '')) notesInput.value = draft?.notes ?? '';
  passButton.setAttribute('aria-pressed', String(draft?.result === 'pass'));
  failButton.setAttribute('aria-pressed', String(draft?.result === 'fail'));
  const done = items.filter((i) => draftOf(i)?.result).length;
  el('progress').textContent = `You have marked ${done} of ${items.length}. Your work is kept in this browser until you export it.`;
}

function select(item: Item): void {
  current = item;
  el('name').textContent = item.label;
  el('about').textContent = aboutText(item);
  say(verdict.disabled ? 'To review, fill in your name and confirm that you are a fluent signer.' : '');
  render();
  play();
}

// --- Drafts

function save(item: Item, change: Partial<Draft>): void {
  const old = draftOf(item) ?? { result: null, notes: '', fingerprint: item.fingerprint, reviewedOn: null };
  drafts[item.kind][item.key] = { ...old, ...change };
  localStorage.setItem(draftsKey(reviewer()), JSON.stringify(drafts));
  render();
}

function mark(result: Result): void {
  if (!current) return;
  if (result === 'fail' && notesInput.value.trim() === '') {
    say('Say what is wrong in the notes, then press Fail.', 'error');
    notesInput.focus();
    return;
  }
  const { label } = current;
  save(current, { result, reviewedOn: today() });
  next();
  say(`${label}: marked ${result === 'pass' ? 'Pass' : 'Fail'}.`);
}

/** Ignores the second half of a double-click, which would mark the next item unseen. */
function markOnce(event: MouseEvent, result: Result): void {
  if (event.detail <= 1) mark(result);
}

/** Moves to the next item without a result, wrapping around at the end. */
function next(): void {
  const at = current ? items.indexOf(current) : -1;
  const rest = [...items.slice(at + 1), ...items.slice(0, Math.max(at, 0))];
  const item = rest.find((i) => !draftOf(i)?.result);
  if (item) select(item);
}

/** Loads this reviewer's drafts, dropping results for anything that has changed since. */
async function openDrafts(): Promise<void> {
  const name = reviewer();
  const saved = name === '' ? null : localStorage.getItem(draftsKey(name));
  drafts = saved ? (JSON.parse(saved) as Drafts) : emptyDrafts();
  const problems: string[] = [];
  for (const notation of Object.keys(drafts.sentences)) {
    try {
      await addSentence(notation);
    } catch (err) {
      // It can't be played any more, so its result no longer stands.
      drafts.sentences[notation] = refreshDraft(drafts.sentences[notation]!, '');
      problems.push(`${notation}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  for (const item of items) {
    const draft = draftOf(item);
    if (!draft) continue;
    const fresh = refreshDraft(draft, item.fingerprint);
    if (draft.result && !fresh.result) problems.push(`${item.label} has changed since you reviewed it. Please review it again.`);
    drafts[item.kind][item.key] = fresh;
  }
  render();
  if (problems.length > 0) say(problems.join('\n'), 'error');
}

// --- Items

function addItem(list: string, item: Omit<Item, 'button'>): Item {
  const button = document.createElement('button');
  button.type = 'button';
  const added: Item = { ...item, button };
  button.addEventListener('click', () => select(added));
  const row = document.createElement('li');
  row.append(button);
  el(list).append(row);
  items.push(added);
  return added;
}

async function addClip(list: string, label: string, sentence: Gloss, clip: Clip): Promise<void> {
  // Played through the sequencer, so the signer sees the sign as it is used.
  const timeline = sequence([sentence], new Map([[clip.gloss, clip]]));
  addItem(list, { kind: 'clips', key: clip.gloss, label, timeline, fingerprint: await fingerprint(clip), clip });
}

/** Adds a sentence to the list, unless it is there already. */
async function addSentence(text: string): Promise<Item> {
  const notation = text.trim().replace(/\s+/g, ' ');
  const existing = () => items.find((i) => i.kind === 'sentences' && i.key === notation);
  const sentences = parseNotation(notation);
  const timeline = sequence(sentences, await loadSentenceClips(sentences));
  const { frames, clipFace } = timeline;
  const hash = await fingerprint({ frames, face: clipFace, in: 0, out: frames.length - 1 });
  return existing() ?? addItem('sentences', { kind: 'sentences', key: notation, label: notation, timeline, fingerprint: hash });
}

function exportReviews(): void {
  const file = buildReviewFile(reviewerInput.value, fluentBox.checked, drafts);
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `mimi-review-${file.reviewer.replace(/[^\p{L}\p{N}]+/gu, '-')}-${today()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  const left = undecided(drafts);
  say(
    [
      `Exported ${file.clips.length} signs and letters and ${file.sentences.length} sentences to ${link.download}.`,
      left.length > 0 ? `Not exported, because they have notes but no result: ${left.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

async function start(): Promise<void> {
  say('Loading…');
  await stage.load(new URLSearchParams(location.search).get('avatar') ?? DEFAULT_AVATAR);
  const signs = await loadSignList();
  const clips = await loadClips([...signs, ...LETTERS.map(letterGloss)]);
  for (const gloss of signs) await addClip('signs', gloss, { signs: [{ gloss }], face: [] }, clips.get(gloss)!);
  for (const letter of LETTERS) {
    await addClip('letters', letter, { signs: [{ fs: letter }], face: [] }, clips.get(letterGloss(letter))!);
  }
  for (const notation of SENTENCES) await addSentence(notation);

  reviewerInput.value = localStorage.getItem(REVIEWER_KEY) ?? '';
  render();
  select(items[0]!);
  await openDrafts();

  reviewerInput.addEventListener('change', () => {
    localStorage.setItem(REVIEWER_KEY, reviewer());
    openDrafts().catch(sayError);
  });
  fluentBox.addEventListener('change', () => {
    say('');
    render();
  });
  notesInput.addEventListener('input', () => current && save(current, { notes: notesInput.value }));
  passButton.addEventListener('click', (event) => markOnce(event, 'pass'));
  failButton.addEventListener('click', (event) => markOnce(event, 'fail'));
  el('next').addEventListener('click', next);
  el('replay').addEventListener('click', play);
  pauseButton.addEventListener('click', () => setPaused(!paused));
  speedSelect.addEventListener('change', () => setPaused(paused));
  loopBox.addEventListener('change', () => {
    stage.loop = loopBox.checked;
  });
  el('add').addEventListener('submit', (event) => {
    event.preventDefault();
    addSentence(el<HTMLInputElement>('notation').value).then(select).catch(sayError);
  });
  el<HTMLButtonElement>('add-button').disabled = false;
  el('export').addEventListener('click', () => {
    try {
      exportReviews();
    } catch (err) {
      sayError(err);
    }
  });
}

start().catch((err: unknown) => {
  console.error(err);
  sayError(err);
});

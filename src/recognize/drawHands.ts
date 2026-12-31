import type { HandFrame, Side } from './handFrame';

/** Pairs of points joined by a line, in MediaPipe's numbering. */
const BONES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4], // thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // little
];

/** The theme's two neutrals. Each hand is outlined in the other's color, so it shows on any video. */
const LIGHT = '#fbfbfe';
const DARK = '#12131c';
const COLORS: Record<Side, { line: string; outline: string }> = {
  right: { line: LIGHT, outline: DARK },
  left: { line: DARK, outline: LIGHT },
};

/** Draws the hands unmirrored. CSS mirrors the canvas together with the video. */
export function drawHands(canvas: HTMLCanvasElement, { width, height, hands }: HandFrame): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  for (const { side, points } of hands) {
    const { line, outline } = COLORS[side];
    const at = (i: number): [number, number] => [points[i]![0] * width, points[i]![1] * height];
    ctx.beginPath();
    for (const [from, to] of BONES) {
      ctx.moveTo(...at(from));
      ctx.lineTo(...at(to));
    }
    for (let i = 0; i < points.length; i++) {
      const [x, y] = at(i);
      ctx.moveTo(x + width / 260, y);
      ctx.arc(x, y, width / 260, 0, 2 * Math.PI);
    }
    ctx.strokeStyle = outline;
    ctx.lineWidth = width / 90;
    ctx.stroke();
    ctx.strokeStyle = line;
    ctx.lineWidth = width / 200;
    ctx.stroke();
  }
}

import type { HandFrame, Side } from './handFrame';

/** Pairs of points joined by a line, in MediaPipe's numbering. */
const BONES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4], // thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // little
];

const COLORS: Record<Side, string> = { right: '#5ad1ff', left: '#ffb454' };

/** Draws the hands unmirrored. CSS mirrors the canvas together with the video. */
export function drawHands(canvas: HTMLCanvasElement, { width, height, hands }: HandFrame): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = width / 200;
  for (const { side, points } of hands) {
    ctx.strokeStyle = ctx.fillStyle = COLORS[side];
    const at = (i: number): [number, number] => [points[i]![0] * width, points[i]![1] * height];
    ctx.beginPath();
    for (const [from, to] of BONES) {
      ctx.moveTo(...at(from));
      ctx.lineTo(...at(to));
    }
    ctx.stroke();
    for (let i = 0; i < points.length; i++) {
      ctx.beginPath();
      ctx.arc(...at(i), width / 130, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

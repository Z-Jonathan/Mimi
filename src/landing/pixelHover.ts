/** Fills a button with small squares, spreading out from the pointer, while it is hovered. */
const CELL = 8;
const FILL_MS = 260;

export function pixelHover(button: HTMLElement): void {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  button.prepend(canvas);
  const ctx = canvas.getContext('2d')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  /** When each square fills, from 0 to 1. */
  let cells: { x: number; y: number; at: number }[] = [];
  let progress = 0;
  let request = 0;

  /** Measures the button and orders its squares by distance from the pointer, with some disorder. */
  function start(px: number, py: number): void {
    canvas.width = button.clientWidth;
    canvas.height = button.clientHeight;
    const far = Math.hypot(Math.max(px, canvas.width - px), Math.max(py, canvas.height - py));
    cells = [];
    for (let y = 0; y < canvas.height; y += CELL) {
      for (let x = 0; x < canvas.width; x += CELL) {
        const distance = Math.hypot(x + CELL / 2 - px, y + CELL / 2 - py) / far;
        cells.push({ x, y, at: Math.min(distance * 0.75 + Math.random() * 0.25, 1) });
      }
    }
  }

  function draw(): void {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = getComputedStyle(button).getPropertyValue('--fill');
    for (const { x, y, at } of cells) if (progress > 0 && at <= progress) ctx.fillRect(x, y, CELL, CELL);
  }

  function run(target: 0 | 1): void {
    cancelAnimationFrame(request);
    let last = performance.now();
    const step = (now: number): void => {
      const change = reduced.matches ? 1 : Math.max(now - last, 0) / FILL_MS;
      last = now;
      progress = target === 1 ? Math.min(progress + change, 1) : Math.max(progress - change, 0);
      draw();
      if (progress !== target) request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
  }

  button.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    const box = canvas.getBoundingClientRect();
    if (progress === 0) start(event.clientX - box.left, event.clientY - box.top);
    run(1);
  });
  button.addEventListener('pointerleave', () => run(0));
}

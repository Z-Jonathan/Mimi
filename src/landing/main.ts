import { pixelHover } from './pixelHover';
import { startSpeller } from './speller';

for (const button of document.querySelectorAll<HTMLElement>('.try, .field button, .button')) pixelHover(button);
startSpeller(document.querySelector<HTMLElement>('.hero')!);

// The avatar is a 27 MB download. It waits until the visitor scrolls near it, and visitors who
// asked to save data keep the still picture.
const figure = document.querySelector<HTMLElement>('#mimi')!;
const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
if (!connection?.saveData) {
  const near = new IntersectionObserver(
    ([entry]) => {
      if (!entry!.isIntersecting) return;
      near.disconnect();
      import('./avatar')
        .then(({ startAvatar }) => startAvatar(figure))
        .catch((err: unknown) => console.error('The live avatar could not start; showing the picture instead.', err));
    },
    // Mostly in view, so that visitors see the sign from its start and the hero has the machine to itself.
    { threshold: 0.4 },
  );
  near.observe(figure);
}

// Vite drops this branch, and the overlay with it, from the production build.
if (import.meta.env.DEV) void import('./gridOverlay');

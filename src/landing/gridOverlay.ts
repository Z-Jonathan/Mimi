/** Development only: press G to show or hide the page's column grid. It reads the grid's CSS variables from style.css. */
const overlay = document.createElement('div');
overlay.id = 'grid-overlay';
overlay.setAttribute('aria-hidden', 'true');
overlay.hidden = true;

const style = document.createElement('style');
style.textContent = `
  #grid-overlay {
    position: fixed; inset: 0; z-index: 9999; pointer-events: none;
    display: grid; grid-template-columns: var(--tracks); column-gap: var(--gap);
    max-width: var(--page); margin: 0 auto; padding: 0 var(--margin);
  }
  #grid-overlay[hidden] { display: none; }
  #grid-overlay > i { background: color-mix(in srgb, var(--accent) 10%, transparent); border: solid color-mix(in srgb, var(--accent) 50%, transparent); border-width: 0 1px; }
`;

/** One strip per column. Phones have fewer columns, so this is redone whenever the overlay opens or the window resizes. */
function draw(): void {
  const columns = Number(getComputedStyle(document.documentElement).getPropertyValue('--columns'));
  overlay.replaceChildren(...Array.from({ length: columns }, () => document.createElement('i')));
}

document.head.append(style);
document.body.append(overlay);
window.addEventListener('resize', draw);
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'g' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  draw();
  overlay.hidden = !overlay.hidden;
});

// Makes this file a module, so main.ts can import it on demand.
export {};

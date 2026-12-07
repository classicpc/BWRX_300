// Small DOM cleanup pass applied after the legacy simulator finishes loading.
// This replaces emoji-like button labels with SVG icons and adds a few clearer labels.
export function upgradeControls() {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.museum button')) {
    if (!button.querySelector('svg')) button.innerHTML = button.innerHTML.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim();
  }
  // These IDs come from the retained legacy markup, so keep the mapping local and explicit.
  const icons: Record<string, { title: string; path: string }> = {
    p3L: { title: 'Rotate left', path: 'm12 5-7 7 7 7M5 12h14' },
    p3R: { title: 'Rotate right', path: 'm12 5 7 7-7 7M5 12h14' },
    rL: { title: 'Rotate left', path: 'm12 5-7 7 7 7M5 12h14' },
    rR: { title: 'Rotate right', path: 'm12 5 7 7-7 7M5 12h14' },
    tL: { title: 'Rotate left', path: 'm12 5-7 7 7 7M5 12h14' },
    tR: { title: 'Rotate right', path: 'm12 5 7 7-7 7M5 12h14' },
    cL: { title: 'Rotate left', path: 'm12 5-7 7 7 7M5 12h14' },
    cR: { title: 'Rotate right', path: 'm12 5 7 7-7 7M5 12h14' },
    iL: { title: 'Rotate left', path: 'm12 5-7 7 7 7M5 12h14' },
    iR: { title: 'Rotate right', path: 'm12 5 7 7-7 7M5 12h14' },
    p3Reset: { title: 'Reset camera', path: 'M3 10a9 9 0 1 1 2 8M3 4v6h6' },
    p3ZoomIn: { title: 'Zoom in', path: 'M21 21l-5-5M8 11h6M11 8v6' },
    p3ZoomOut: { title: 'Zoom out', path: 'M21 21l-5-5M8 11h6' },
  };
  for (const [id, icon] of Object.entries(icons)) {
    const button = document.getElementById(id);
    if (!button) continue;
    button.classList.add('toolbar-icon');
    button.title = icon.title; button.setAttribute('aria-label', icon.title);
    button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${id.includes('Zoom') ? '<circle cx="11" cy="11" r="7"/>' : ''}<path d="${icon.path}"/></svg>`;
  }
  const labels = document.getElementById('p3Lab');
  labels?.setAttribute('aria-pressed', 'true');
  if (labels) { labels.textContent = 'All labels'; labels.title = 'Toggle all component labels on the 3D plant'; }
  document.getElementById('lever')?.setAttribute('title', 'Control rod insertion: 100% is fully off, 20% is the full-power operating floor.');
  const brand = document.querySelector('.brand small');
  if (brand) brand.textContent = 'Small modular reactor simulator';
}
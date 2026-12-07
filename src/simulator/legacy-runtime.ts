// Load one of the retained browser-only simulator scripts from public/reactor/js.
export function loadSimulatorScript(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    // The simulator is hosted at the repository subpath on GitHub Pages.
    // BASE_URL is `/` locally and `/BWRX_300/` for the Pages build.
    script.src = `${import.meta.env.BASE_URL}reactor/js/${name}.js`;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load ${name}`));
    document.body.appendChild(script);
  });
}

// Bring in the shared simulation/runtime scripts first, then load the screen-specific
// controller for either the main control room or the detail/cutaway page.
export async function initializeSimulator(detail: boolean) {
  for (const name of ['model', 'renderer3d', 'views']) await loadSimulatorScript(name);
  if (detail) {
    const tubes = document.getElementById('itubes');
    if (tubes) tubes.innerHTML = Array.from({ length: 14 }, (_, i) => `<line x1="${206 + i * 24}" x2="${206 + i * 24}" y1="136" y2="236" stroke="#6f8b94" stroke-width="5"/><path id="iT${i}" class="flow" d="M${206 + i * 24},136 V236" stroke="#dce9ec" stroke-width="1.8"/>`).join('');
  }
  await loadSimulatorScript(detail ? 'detail' : 'ui');
}

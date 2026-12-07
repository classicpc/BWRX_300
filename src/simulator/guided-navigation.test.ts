import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import markup from './legacy/control.html?raw';
import type {} from './demo';

// Load the retained browser scripts directly so the guided-flow tests can exercise the
// same runtime code the real simulator uses in the browser.
const script = (name: string) => readFileSync(resolve(process.cwd(), 'public', 'reactor', 'js', `${name}.js`), 'utf8');

describe('guided startup navigation', () => {
  // These tests verify that the guided sequence, detail-window sync, and SCRAM recovery
  // prompts still line up with the underlying simulator state.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    vi.stubGlobal('BroadcastChannel', class { postMessage() {} });
    document.body.innerHTML = `<div class="museum">${markup}</div>`;
    window.eval(script('model'));
    window.eval(script('ui'));
    window.__bwr?.jumpToStage(0);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete window.__bwr;
    document.body.innerHTML = '';
  });

  it('navigates between all startup steps in either direction', () => {
    for (const stage of [2, 3, 4, 0, 1, 2, 1, 4, 2, 0]) {
      document.querySelector<HTMLButtonElement>(`[data-guide-step="${stage}"]`)!.click();
      expect(document.querySelector('.guide-step-button.active')?.getAttribute('data-guide-step')).toBe(String(stage));
      expect(document.querySelector('.guide-step')?.textContent).toContain(stage === 4 ? 'PLANT ONLINE' : `STEP ${stage + 1} OF 5`);
      if (stage === 2) {
        expect(document.getElementById('lever')).toHaveAttribute('aria-valuenow', '20');
        expect(document.getElementById('btnFastHeat')).toBeVisible();
        window.__bwr?.tick(0);
        expect(document.querySelector('.guide-step-button.active')?.getAttribute('data-guide-step')).toBe('2');
      }
    }
  });

  it('can keep focus on the control room while syncing detail navigation', () => {
    const mainFocus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    const detailWindow = {
      closed: false,
      focus: vi.fn(),
      postMessage: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(detailWindow as unknown as Window);

    window.__bwr?.openDetailWindow('rpv', { keepMainFocus: true });
    window.__bwr?.openDetailWindow('ic', { keepMainFocus: true });

    expect(window.open).toHaveBeenCalledWith(expect.stringContaining('stayMain=1'), expect.any(String));
    expect(mainFocus).toHaveBeenCalled();
    expect(detailWindow.focus).not.toHaveBeenCalled();
    expect(detailWindow.postMessage).toHaveBeenCalledWith({ type: 'NAVIGATE_PART', part: 'ic' }, '*');
  });

  it('tracks operator actions and remains on warmup until the power phase', () => {
    document.querySelector<HTMLButtonElement>('[data-guide-step="1"]')!.click();
    window.__bwr?.setLever(20);
    window.__bwr?.tick(0);
    expect(document.querySelector('.guide-step-button.active')?.getAttribute('data-guide-step')).toBe('2');
    expect(document.querySelector('.guide-step')?.textContent).toContain('STEP 3 OF 5');

    document.getElementById('btnFastHeat')!.click();
    window.__bwr?.tick(0.05);
    expect(document.querySelector('.guide-step-button.active')?.getAttribute('data-guide-step')).toBe('3');
  });

  it('shows the feedwater-trip guidance during the online operating stage', () => {
    document.querySelector<HTMLButtonElement>('[data-guide-step="4"]')!.click();
    window.__bwr?.tick(1);
    expect(document.getElementById('missionHero')).toHaveAttribute('data-guide-status', 'online');
    expect(document.querySelector('.guide-do')).toHaveTextContent('24 hours');

    window.__bwr?.tick(20);
    expect(document.getElementById('missionHero')).toHaveAttribute('data-guide-status', 'scram');
    expect(document.querySelector('.guide-head')).toHaveTextContent('FEEDWATER TRIP');
    expect(document.querySelector('.guide-do')).toHaveTextContent('Feedwater pump tripped');
    expect(window.__bwr?.S.level).toBeLessThan(100);
  });
});

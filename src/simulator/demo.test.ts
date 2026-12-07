import { describe, expect, it } from 'vitest';
import { demoDemand, type DemoState } from './demo';

const state: DemoState = { phase: 'grid', t: 0, lever: 100, disp: 300, fwOK: true, ev: { tu: 0 }, ctl: { rfpStby: false } };

describe('Hands-free operator', () => {
  // These checks keep the scripted demo behavior stable as the simulator logic changes.
  it('reduces demand below the original 45% feedwater recovery threshold', () => {
    expect(demoDemand({ ...state, fwOK: false })).toBe(55);
  });
  it('reduces demand below the original 28% grid emergency threshold', () => {
    expect(demoDemand({ ...state, ev: { tu: 1 } })).toBe(55);
  });
  it('matches a 150 MWe dispatch at 60% insertion', () => {
    expect(demoDemand({ ...state, disp: 150 })).toBe(60);
  });
  it('walks startup lever through 80%, 50%, then 20% as heat-up progresses', () => {
    expect(demoDemand({ ...state, phase: 'heatup', lever: 100, Tc: 60 })).toBe(80);
    expect(demoDemand({ ...state, phase: 'heatup', lever: 80, Tc: 140 })).toBe(80);
    expect(demoDemand({ ...state, phase: 'heatup', lever: 80, Tc: 220 })).toBe(50);
    expect(demoDemand({ ...state, phase: 'heatup', lever: 50, Tc: 240 })).toBe(50);
    expect(demoDemand({ ...state, phase: 'heatup', lever: 50, Tc: 260 })).toBe(20);
  });
});
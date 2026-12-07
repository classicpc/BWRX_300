import { describe, expect, it } from 'vitest';
import { scenarioSafe, operatorGrade, scenarios } from './scenarios';

const state = { pw: 1, p: 7.2, level: 100, mwe: 300, scram: false, icOpen: false, qic: 0, lever: 100, ctl: { rfpStby: false } };

describe('Narrative scenarios', () => {
  // Scenario grading is intentionally rule-based, so the expected outcomes are easy to verify.
  it('includes grid demand, feedwater loss, and earthquake scram', () => {
    expect(scenarios.map(s => s.id)).toEqual(['grid', 'feedwater', 'earthquake']);
  });
  it('requires target electrical output without unsafe reactor power', () => {
    expect(scenarioSafe('grid', state)).toBe(true);
    expect(scenarioSafe('grid', { ...state, mwe: 280 })).toBe(false);
    expect(scenarioSafe('grid', { ...state, pw: 1.13 })).toBe(false);
  });
  it('accepts standby feedwater but rejects uncovered water inventory', () => {
    expect(scenarioSafe('feedwater', { ...state, ctl: { rfpStby: true } })).toBe(true);
    expect(scenarioSafe('feedwater', { ...state, level: 80, ctl: { rfpStby: true } })).toBe(false);
  });
  it('requires shutdown and active passive cooling after earthquake', () => {
    const shutdown = { ...state, pw: 0.01, scram: true, icOpen: true, qic: 70 };
    expect(scenarioSafe('earthquake', shutdown)).toBe(true);
    expect(scenarioSafe('earthquake', { ...shutdown, icOpen: false })).toBe(false);
  });
  it('does not award a passing grade to an unsuccessful run', () => {
    expect(operatorGrade(false, 3)).toBe('Retry');
    expect(operatorGrade(true, 3)).toBe('A');
  });
});
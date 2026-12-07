import type { SimulationState } from './demo';

// Short challenge presets used by the scenario menu in the React wrapper.
export const scenarios = [
  { id: 'grid', number: '01', name: 'Grid demand spike', duration: 60, briefing: 'Electricity demand has increased. Bring the plant up to 300 MWe without crossing a safety limit.', objective: 'Hold output within 12 MWe of 300 for five seconds.', takeaway: 'Smooth rod movement helps keep reactor power and turbine output in balance.' },
  { id: 'feedwater', number: '02', name: 'Loss of feedwater', duration: 60, briefing: 'The main feedwater pump has tripped. Lower reactor demand to slow boil-off and protect water level.', objective: 'Restore stable water level above 85% for five seconds.', takeaway: 'Lower power reduces steam production and gives the system time to recover water inventory.' },
  { id: 'earthquake', number: '03', name: 'Earthquake scram', duration: 60, briefing: 'A seismic signal has scrammed the reactor. Confirm shutdown and rely on passive cooling to remove decay heat.', objective: 'Confirm low reactor power, covered fuel, safe pressure, and passive cooling for five seconds.', takeaway: 'A scram stops the chain reaction, but decay heat still has to be removed.' },
] as const;

export type Scenario = (typeof scenarios)[number];

// Basic pass/fail rules for each scenario. These are intentionally simple and visible
// in code so the grading logic is easy to explain and adjust.
export function scenarioSafe(id: string, state: Pick<SimulationState, 'pw' | 'p' | 'level' | 'mwe' | 'scram' | 'icOpen' | 'qic' | 'lever' | 'ctl'>): boolean {
  if (state.level < 75 || state.p >= 8.0) return false;
  if (id === 'earthquake') return state.scram && state.pw < 0.05 && state.icOpen && state.qic > 0;
  if (state.scram || state.pw >= 1.12) return false;
  if (id === 'feedwater') return state.level >= 85 && (state.ctl.rfpStby || state.lever <= 45);
  return Math.abs(state.mwe - 300) <= 12;
}

export function operatorGrade(success: boolean, stars: number): string {
  if (!success) return 'Retry';
  return stars >= 3 ? 'A' : stars >= 2 ? 'B' : 'C';
}

export function clock(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}
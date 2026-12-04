import type { SimulationState } from './demo';

export const scenarios = [
  { id: 'grid', number: '01', name: 'Grid demand spike', duration: 60, briefing: 'A cold front has pushed electricity demand up. The grid needs 300 MWe. Bring output up steadily without crossing a safety limit.', objective: 'Hold output within 12 MWe of 300 for five seconds.', takeaway: 'Smooth control-rod movements keep power and steam production in balance.' },
  { id: 'feedwater', number: '02', name: 'Loss of feedwater', duration: 60, briefing: 'The main feedwater pump has tripped. Water is still boiling away. Cut reactor demand to 45% or below so less water boils off.', objective: 'Restore stable water level above 85% for five seconds.', takeaway: 'Water removes heat and covers the fuel. Reducing power slows boil-off until feedwater is back.' },
  { id: 'earthquake', number: '03', name: 'Earthquake scram', duration: 60, briefing: 'A seismic signal has shut down the reactor. The chain reaction stops, but decay heat remains. Verify shutdown and let the isolation condenser remove heat.', objective: 'Confirm low reactor power, covered fuel, safe pressure, and passive cooling for five seconds.', takeaway: 'A scram stops the chain reaction, not decay heat. Gravity-fed cooling continues protecting the core.' },
] as const;

export type Scenario = (typeof scenarios)[number];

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
// Small subset of simulator state used by the hands-free startup logic.
export interface DemoState {
  phase: string;
  t: number;
  lever: number;
  Tc?: number;
  disp: number;
  fwOK: boolean;
  ev: { tu: number };
  ctl: { rfpStby: boolean };
}

// Convert the current simulated conditions into the next target lever position for the demo.
export function demoDemand(state: DemoState): number {
  if (state.phase === 'idle') return 100;
  if (!state.fwOK) return 55;
  if (state.ev.tu === 1) return 55;
  if (state.phase === 'heatup') {
    const coreTemp = state.Tc ?? 30;
    if (state.lever >= 80 && coreTemp < 180) return 80;
    if (state.lever >= 50 && coreTemp < 250) return 50;
    return 20;
  }
  if (state.phase === 'grid') {
    const dispatch = Math.max(0, Math.min(300, state.disp));
    return dispatch >= 300 ? 20 : Math.max(20, 100 - (dispatch / 300) * 80);
  }
  return 20;
}

export interface SimulationState extends DemoState {
  pw: number; p: number; Tc: number; level: number; mwe: number; rpm: number;
  scram: boolean; icOpen: boolean; qic: number; score: number; evPass: number;
  mode?: string; free?: boolean;
  why: string; log: { t: number; msg: string; kind: string; i: number }[];
}

type DetailWindowOptions = {
  keepMainFocus?: boolean;
};

declare global {
  interface Window {
    __openShiftBrief?: () => void;
    __setPlantMode?: (mode: '2d' | '3d') => void;
    __setTourView?: () => void;
    __setTourFocus?: (part: 'whole' | 'rpv' | 'ic' | 'turb' | 'cond') => void;
    __bwr?: {
      S: SimulationState;
      setLever: (value: number) => void;
      tick: (seconds: number) => void;
      summary: () => { acc: number; heat: number; stars: number };
      startChallenge: (kind: string) => void;
      startNewRun: () => void;
      jumpToStage: (stage: number) => void;
      openDetailWindow: (part: 'rpv' | 'ic' | 'turb' | 'cond', options?: DetailWindowOptions) => void;
      selectDetailSubpart?: (part: 'rpv' | 'ic' | 'turb' | 'cond', tag: string, options?: DetailWindowOptions) => void;
      setExperience: (experience: 'guided-basic' | 'guided-advanced' | 'free-basic' | 'free-advanced') => void;
      startScramScenario: () => void;
      finishChallenge: (kind: string, success: boolean) => void;
      selectSubsystem: (part: string | null) => void;
    };
  }
}

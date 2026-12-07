import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp, FlaskConical, Hand, Play, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { initializeSimulator } from './legacy-runtime';
import { Welcome } from './Welcome';
import { ExhibitModal } from './ExhibitModal';
import { ExhibitHelp } from './ExhibitHelp';
import { Debrief, type DebriefData } from './Debrief';
import { scenarios, scenarioSafe, operatorGrade, clock, type Scenario } from './scenarios';
import { upgradeControls } from './upgrade-controls';
import { createPlantAudio } from './audio';

// The retained simulator still expects to own a chunk of raw HTML.
// Memoizing this wrapper avoids re-injecting that markup and wiping the DOM nodes
// that the legacy scripts already attached listeners to.
const LegacyMarkup = memo(function LegacyMarkup({ markup }: { markup: string }) {
  return <div dangerouslySetInnerHTML={{ __html: markup }} />;
});

const demoStages = [
  { name: 'Start the plant', description: 'Start the reactor from cold standby and begin the startup sequence.' },
  { name: 'Remove rod insertion', description: 'Use the control-rod insertion lever to lower insertion to 80%, 50%, then 20% and begin heat-up.' },
  { name: 'Warm the reactor', description: 'Warm the core to operating pressure with controlled heat-up.' },
  { name: 'Reach full power', description: 'Hold 20% insertion on the control-rod insertion lever—the operating floor—to bring the turbine to full power.' },
  { name: 'Follow the grid', description: 'Match electrical output to the grid dispatch request.' },
];

const startupTourSlides = [
  { title: 'Nuclear energy', text: 'The BWRX-300 uses fission to make heat. That heat makes steam, drives a turbine, and produces electricity.' },
  { title: 'What is nuclear fission?', text: 'A neutron splits a uranium-235 nucleus into smaller parts. That releases heat and more neutrons, which keeps the chain reaction going in a controlled way.' },
  { title: 'The reactor core', text: 'Fuel pellets sit inside fuel channels in the reactor core. The fuel provides heat while the control rods regulate reactor power.' },
  { title: 'Control rods', text: 'Control rods absorb neutrons. Raising them allows more fission; lowering them reduces power.' },
  { title: 'Natural circulation coolant', text: 'Water circulates through the reactor by natural circulation. Hotter water rises through the chimney and cooler water returns downward.' },
  { title: 'The pressure vessel', text: 'The reactor core and chimney sit inside the pressure vessel, which holds the coolant and steam at operating pressure.' },
  { title: 'Isolation condenser', text: 'The isolation condenser removes decay heat without normal pump-driven cooling by condensing steam and returning water to the vessel.' },
  { title: 'Turbine and generator', text: 'Steam from the reactor drives the turbine and generator to produce electricity for the grid.' },
  { title: 'Condenser', text: 'After leaving the turbine, steam is condensed back into water and returned to the feedwater system.' },
] as const;

const introFocusBySlide = ['whole', 'rpv', 'rpv', 'rpv', 'rpv', 'rpv', 'ic', 'turb', 'cond'] as const;
const introDetailBySlide = ['rpv', 'rpv', 'rpv', 'rpv', 'rpv', 'rpv', 'ic', 'turb', 'cond'] as const;
const introSubpartBySlide = [null, null, 'fuel', 'rods', 'fw', 'vessel', 'pool', 'gen', 'hotwell'] as const;

type SimulatorProps = {
  markup: string;
  detail?: boolean;
};

// Main bridge between the retained browser-only simulator and the React exhibit UI.
// React handles overlays, onboarding, scenarios, and debriefs; the underlying plant
// state still lives in the legacy simulator exposed on `window.__bwr`.
export function Simulator({ markup, detail = false }: Readonly<SimulatorProps>) {
  const started = useRef(false);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<Element | null>(null);
  const [demo, setDemo] = useState(false);
  const [introTour, setIntroTour] = useState<number | null>(null);
  const [demoStage, setDemoStage] = useState(0);
  const demoStageRef = useRef(0);
  const [welcome, setWelcome] = useState(!detail);
  const [help, setHelp] = useState(false);
  const [scenarioMenu, setScenarioMenu] = useState(false);
  const [challenge, setChallenge] = useState<Scenario | null>(null);
  const challengeRef = useRef<Scenario | null>(null);
  const challengeHold = useRef(0);
  const [debrief, setDebrief] = useState<DebriefData | null>(null);
  const debriefKey = useRef('');
  const [hud, setHud] = useState({ temperature: 30, pressure: 0.1, level: 100, time: 0, emergency: false });
  const [canvasTarget, setCanvasTarget] = useState<Element | null>(null);
  const [tourTarget, setTourTarget] = useState<Element | null>(null);
  const [sound, setSound] = useState(false);
  const audio = useRef<ReturnType<typeof createPlantAudio> | null>(null);
  const resolvedEmergency = useRef(false);
  const [experience, setExperience] = useState<'guided-basic' | 'guided-advanced' | 'free-basic' | 'free-advanced'>('guided-basic');
  const stepTwoReached80At = useRef<number | null>(null);
  const demoSequenceRef = useRef({
    stage: 'to80' as 'to80' | 'hold80' | 'to50' | 'hold50' | 'to20' | 'wait685' | 'hold685' | 'fwDrain' | 'scram',
    timerStart: 0,
  });

  // Load the retained simulator scripts once, then capture the DOM mount points
  // that React uses for portals (header tools, HUD overlay, startup tour panel).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    initializeSimulator(detail).then(() => {
      upgradeControls();
      if (!detail) {
        setTarget(document.querySelector('.header-right'));
        setCanvasTarget(document.querySelector('.canvas-wrap'));
        setTourTarget(document.querySelector('.mission-hero'));
      }
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'The simulator could not load.'));
  }, [detail]);

  // Poll the legacy simulator state a few times per second and mirror only the small
  // pieces of state the React layer needs for overlays, scoring, and the debrief dialog.
  useEffect(() => {
    if (detail) return;
    let previousTime = 0;
    const interval = window.setInterval(() => {
      const controls = window.__bwr;
      if (!controls) return;
      const state = controls.S;
      if (state.t < previousTime) { debriefKey.current = ''; resolvedEmergency.current = false; }
      const emergency = !resolvedEmergency.current && (state.phase === 'failed' || state.scram || (!state.fwOK && !state.ctl.rfpStby) || state.ev.tu === 1);
      setHud({ temperature: state.Tc, pressure: state.p, level: state.level, time: state.t, emergency });
      audio.current?.update(state.phase === 'idle' ? 0 : state.pw, emergency);
      if (audio.current) document.querySelector('.museum')?.setAttribute('data-audio-peak', audio.current.peak().toFixed(5));
      const active = challengeRef.current;
      const delta = Math.max(0, state.t - previousTime);
      previousTime = state.t;
      let finished = ['complete', 'failed'].includes(state.phase) || (!active && !state.free && state.mode !== 'free' && state.scram && !['guided', 'advanced'].includes(state.mode || ''));
      let success = state.phase === 'complete';
      if (active) {
        challengeHold.current = scenarioSafe(active.id, state) ? challengeHold.current + delta : 0;
        success = challengeHold.current >= 5;
        finished = success || state.t >= active.duration || state.phase === 'failed' || (active.id !== 'earthquake' && state.scram);
      }
      if (!finished || debriefKey.current) return;
      debriefKey.current = `${state.phase}-${state.t}`;
      if (active) {
        controls.finishChallenge(active.id, success);
        resolvedEmergency.current = success;
        setChallenge(null);
      }
      const result = controls.summary();
      const title = active?.name || (success ? 'Shift complete' : 'Safety shutdown');
      const grade = operatorGrade(success, active ? 3 : result.stars);
      const score = active && success
        ? 300 + Math.round(Math.max(0, active.duration - state.t) * 5)
        : Math.round(Math.max(0, state.score));
      const accuracy = active ? (success ? 100 : 0) : Math.round(result.acc * 100);
      const events = active ? (success ? 1 : 0) : state.evPass;
      const takeaway = active?.takeaway
        || (success
          ? 'Natural circulation, passive cooling, and timely operator action kept the plant safe.'
          : `The protection system responded to ${state.why || 'an unsafe condition'}. Use the water, pressure, and power readings to plan your next run.`);
      const timeline = state.log
        .filter(event => event.kind !== 'info' || event.msg.includes('started') || event.msg.includes('Operator') || event.msg.includes('Scenario'))
        .map(event => ({ t: event.t, msg: event.msg }))
        .slice(-14);

      setDebrief({
        title,
        success,
        grade,
        score,
        accuracy,
        elapsed: state.t,
        events,
        takeaway,
        timeline,
      });
      setDemo(false);
    }, 250);
    return () => { window.clearInterval(interval); audio.current?.close(); audio.current = null; };
  }, [detail]);

  function resetRun() {
    challengeRef.current = null; challengeHold.current = 0; setChallenge(null);
    debriefKey.current = ''; setDebrief(null); setDemo(false);
    resolvedEmergency.current = false;
    window.__bwr?.startNewRun();
  }

  function beginChallenge(scenario: Scenario) {
    setDemo(false); setScenarioMenu(false); setChallenge(scenario);
    challengeRef.current = scenario; challengeHold.current = 0; debriefKey.current = ''; setDebrief(null);
    resolvedEmergency.current = false;
    window.__bwr?.startChallenge(scenario.id);
  }

  function toggleSound() {
    if (audio.current) { audio.current.close(); audio.current = null; setSound(false); }
    else { audio.current = createPlantAudio(); setSound(true); }
  }

  // Hands-free startup mode. This drives the same controls a user would use, but blocks
  // most operator input so the demo can run predictably from start to finish.
  useEffect(() => {
    if (!demo) return;
    window.__bwr?.openDetailWindow('rpv', { keepMainFocus: true });
    // Lets the control-room script hold back its instruction card while the demo runs itself.
    const root = document.querySelector('.museum');
    root?.setAttribute('data-demo', '');
    challengeRef.current = null; setChallenge(null); debriefKey.current = ''; setDebrief(null);
    resolvedEmergency.current = false;
    // The demo walks the normal startup, so a Free Play session is switched to its Guided equivalent.
    const mode = window.__bwr?.S.mode ?? '';
    if (mode.startsWith('free')) window.__bwr?.setExperience(mode.endsWith('advanced') ? 'guided-advanced' : 'guided-basic');
    window.__bwr?.jumpToStage(0);
    window.__setPlantMode?.('3d');
    window.__setTourView?.();
    setDemoStage(0);
    demoStageRef.current = 0;
    stepTwoReached80At.current = null;
    demoSequenceRef.current = { stage: 'to80', timerStart: 0 };
    // Real-time by default; the speed buttons stay available to the viewer.
    document.querySelector<HTMLButtonElement>('[data-speed="1"]')?.click();
    const blockOperatorControls = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('#p3c, .museum-mode-switch, .demo-tour, .startup-intro-tour, .popup-blocked-banner, .detail-popup')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    root?.addEventListener('pointerdown', blockOperatorControls, true);
    root?.addEventListener('click', blockOperatorControls, true);
    root?.addEventListener('keydown', blockOperatorControls, true);
    root?.addEventListener('contextmenu', blockOperatorControls, true);
    const interval = window.setInterval(() => {
      const controls = window.__bwr;
      if (!controls) return;
      const state = controls.S;
      const seq = demoSequenceRef.current;
      const now = performance.now();

      state.ctl.rfpStby = false;

      if (state.phase === 'idle') {
        controls.setLever(100);
        document.querySelector<HTMLButtonElement>('#start')?.click();
        seq.stage = 'to80';
        return;
      }

      if (state.scram || seq.stage === 'scram') {
        controls.setLever(100);
        state.ctl.slc = true;
        if (state.boron >= 0.9 || state.phase === 'failed') {
          setDemo(false);
        }
        return;
      }

      if (seq.stage === 'to80') {
        controls.setLever(80);
        if (state.ctl.rodCmd <= 80) { seq.stage = 'hold80'; seq.timerStart = now; }
      } else if (seq.stage === 'hold80') {
        controls.setLever(80);
        if (now - seq.timerStart >= 10000) seq.stage = 'to50';
      } else if (seq.stage === 'to50') {
        controls.setLever(50);
        if (state.ctl.rodCmd <= 50) { seq.stage = 'hold50'; seq.timerStart = now; }
      } else if (seq.stage === 'hold50') {
        controls.setLever(50);
        if (now - seq.timerStart >= 10000) seq.stage = 'to20';
      } else if (seq.stage === 'to20') {
        controls.setLever(20);
        if (state.ctl.rodCmd <= 20) seq.stage = 'wait685';
      } else if (seq.stage === 'wait685') {
        controls.setLever(20);
        if (state.p >= 6.85) { seq.stage = 'hold685'; seq.timerStart = now; }
      } else if (seq.stage === 'hold685') {
        controls.setLever(20);
        if (now - seq.timerStart >= 10000) {
          window.BWR?.inject(state, 'fw');
          seq.stage = 'fwDrain';
        }
      } else if (seq.stage === 'fwDrain') {
        controls.setLever(20);
      }
    }, 250);
    return () => {
      window.clearInterval(interval);
      root?.removeEventListener('pointerdown', blockOperatorControls, true);
      root?.removeEventListener('click', blockOperatorControls, true);
      root?.removeEventListener('keydown', blockOperatorControls, true);
      root?.removeEventListener('contextmenu', blockOperatorControls, true);
      root?.removeAttribute('data-demo');
      window.__bwr?.jumpToStage(0);
      window.__setPlantMode?.('3d');
      document.querySelector<HTMLButtonElement>('[data-speed="1"]')?.click();
    };
  }, [demo]);

  function jumpDemoStage(stage: number) {
    window.__bwr?.jumpToStage(stage);
    const detailParts = ['rpv', 'rpv', 'ic', 'turb', 'cond'] as const;
    window.__bwr?.openDetailWindow(detailParts[stage] || 'rpv', { keepMainFocus: true });
    setDemoStage(stage);
    demoStageRef.current = stage;
  }

  function beginStartupTour() {
    document.querySelector('.museum')?.setAttribute('data-demo', '');
    window.__setPlantMode?.('3d');
    window.__setTourView?.();
    window.__bwr?.jumpToStage(0);
    setDemoStage(0);
    demoStageRef.current = 0;
    window.__bwr?.openDetailWindow('rpv', { keepMainFocus: true });
    setDemo(false);
    setIntroTour(0);
    window.__setTourFocus?.('whole');
  }

  // Keep the intro slide text, camera focus, and matching detail cutaway in sync.
  function showIntroSlide(index: number) {
    setIntroTour(index);
    const detailPart = introDetailBySlide[index];
    const subpart = introSubpartBySlide[index];
    window.__setTourFocus?.(introFocusBySlide[index]);
    window.__bwr?.openDetailWindow(detailPart, { keepMainFocus: true });
    if (subpart) {
      window.__bwr?.selectDetailSubpart?.(detailPart, subpart, { keepMainFocus: true });
    }
  }

  function nextIntroSlide() {
    if (introTour === null) return;
    if (introTour >= startupTourSlides.length - 1) {
      setIntroTour(null);
      setDemo(true);
      return;
    }
    showIntroSlide(introTour + 1);
  }

  function previousIntroSlide() {
    if (introTour === null || introTour === 0) return;
    showIntroSlide(introTour - 1);
  }

  function toggleDemo() {
    if (demo) {
      setDemo(false);
      document.querySelector('.museum')?.removeAttribute('data-demo');
      window.__bwr?.jumpToStage(0);
      window.__setPlantMode?.('3d');
      return;
    }
    beginStartupTour();
  }

  return <div className="museum">
    {error && <div role="alert" className="bg-destructive text-destructive-foreground p-4">{error}</div>}
    <LegacyMarkup markup={markup} />
    {target && createPortal(<div className="museum-mode-switch"><Button variant="outline" size="sm" onClick={toggleDemo} title={demo ? 'Stop the hands-free demonstration and operate the plant yourself' : 'Watch a hands-free startup demonstration'}>
      {demo ? <Hand /> : <Play />}{demo ? 'Take the controls' : 'Watch startup'}
    </Button>
    </div>, target)}
    {target && createPortal(<div className="museum-tools"><Button variant="ghost" size="icon" onClick={() => setScenarioMenu(true)} aria-label="Scenarios" title="Scenario briefings"><FlaskConical /></Button>
    <Button variant="ghost" size="icon" onClick={() => setHelp(true)} aria-label="What am I looking at?" title="What am I looking at?"><CircleHelp /></Button>
    <Button variant="ghost" size="icon" onClick={toggleSound} aria-pressed={sound} aria-label={sound ? 'Mute sound' : 'Enable sound'} title={sound ? 'Mute sound' : 'Enable reactor hum and alarms'}>{sound ? <Volume2 /> : <VolumeX />}</Button></div>, target)}
    {canvasTarget && createPortal(<><div className="museum-hud"><div><span>Core temperature</span><b>{hud.temperature.toFixed(0)} °C</b></div><div><span>Steam pressure</span><b>{hud.pressure.toFixed(2)} MPa</b></div><div><span>Water inventory</span><b>{hud.level.toFixed(0)}%</b></div></div>
      <div className="museum-legend"><span><i />Water</span><span><i className="legend-hot" />Steam / heat</span><span><i className="legend-grid" />Electricity</span></div>
      {challenge && <div className="challenge-strip"><b>{challenge.name}</b><span>{challenge.objective}</span><time>{clock(challenge.duration - hud.time)}</time></div>}
    </>, canvasTarget)}
    {tourTarget && demo && createPortal(<div className="demo-tour" role="region" aria-label="Startup tour">
      <div className="demo-tour-content">
        <span className="demo-tour-step">STEP {demoStage + 1} OF 5</span>
        <h2>{demoStages[demoStage].name}</h2>
        <p>{demoStages[demoStage].description}</p>
      </div>
      <div className="demo-tour-actions">
        <Button variant="outline" size="sm" onClick={() => setDemo(false)}>Skip</Button>
        <Button variant="outline" size="sm" disabled={demoStage === 0} onClick={() => jumpDemoStage(demoStage - 1)}>Back</Button>
        <Button size="sm" disabled={demoStage === 4} onClick={() => jumpDemoStage(demoStage + 1)}>Next</Button>
      </div>
    </div>, tourTarget)}
    {hud.emergency && !welcome && <div className="emergency-edge" aria-hidden="true" />}
    {target && introTour !== null && createPortal(<div className="startup-intro-tour" role="dialog" aria-modal="true" aria-label="Startup introduction">
      <section className="startup-intro-panel">
        <h2>{startupTourSlides[introTour].title}</h2>
        <p>{startupTourSlides[introTour].text}</p>
        <div className="startup-intro-actions">
          <Button variant="outline" size="sm" onClick={() => { setIntroTour(null); setDemo(true); }}>Skip</Button>
          <Button variant="outline" size="sm" disabled={introTour === 0} onClick={previousIntroSlide}>Back</Button>
          <Button size="sm" onClick={nextIntroSlide}>{introTour === startupTourSlides.length - 1 ? 'Start steps' : 'Next'}</Button>
        </div>
      </section>
    </div>, target.closest('.museum') || target)}
    {welcome && <Welcome ready={!!target} onExperience={setExperience} onEnter={() => { setWelcome(false); window.__bwr?.setExperience(experience); }} onDemo={() => { setWelcome(false); beginStartupTour(); }} />}
    <ExhibitModal title="What am I looking at?" open={help} onClose={() => setHelp(false)}><ExhibitHelp /></ExhibitModal>
    <ExhibitModal title="Choose your next shift" open={scenarioMenu} onClose={() => setScenarioMenu(false)}><div className="scenario-list">{scenarios.map(scenario => <section className="scenario-item" key={scenario.id}><div><span>SCENARIO {scenario.number} · {scenario.duration} SECONDS</span><h3>{scenario.name}</h3><p>{scenario.briefing}</p></div><Button onClick={() => beginChallenge(scenario)}>Begin <Play /></Button></section>)}</div></ExhibitModal>
    <ExhibitModal title={debrief?.title || 'Operator debrief'} open={!!debrief} onClose={() => setDebrief(null)}>{debrief && <Debrief data={debrief} onReplay={resetRun} />}</ExhibitModal>
  </div>;
}

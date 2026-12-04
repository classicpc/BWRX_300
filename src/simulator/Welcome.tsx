import { useState } from 'react';
import { Atom } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Experience = 'guided-basic' | 'guided-advanced' | 'free-basic' | 'free-advanced';

export function Welcome({ ready, onEnter, onDemo, onExperience }: { ready: boolean; onEnter: () => void; onDemo: () => void; onExperience: (experience: Experience) => void }) {
  const [mode, setMode] = useState<'guided' | 'free' | null>(null);
  const [environment, setEnvironment] = useState<'basic' | 'advanced' | null>(null);
  const chooseMode = (nextMode: 'guided' | 'free') => { setMode(nextMode); setEnvironment(null); };
  const chooseEnvironment = (nextEnvironment: 'basic' | 'advanced') => {
    if (!mode) return;
    setEnvironment(nextEnvironment);
    onExperience(`${mode}-${nextEnvironment}` as Experience);
  };

  return <section className="museum-welcome" aria-label="BWRX-300 introduction">
    <canvas id="introPlant" aria-label="Animated cutaway of the BWRX-300 plant" />
    <header className="welcome-header">
      <span className="welcome-wordmark flex items-center gap-3"><Atom className="text-primary" size={22} /> BWRX-300</span>
    </header>
    <div className="welcome-content">
      <h1>BWRX-300</h1>
      <h2>Run a reactor. Keep it safe.</h2>
      <p>Explore how a small modular reactor transforms heat into electricity, trace the journey of power to the grid, and discover the safety systems that keep the reactor protected.</p>
      <div className="welcome-experience" aria-label="Choose simulator experience">
        <div className="welcome-choice-group"><span>CHOOSE EXPERIENCE</span>
          <Button variant={mode === 'guided' ? 'default' : 'ghost'} aria-pressed={mode === 'guided'} onClick={() => chooseMode('guided')}>Guided</Button>
          <Button variant={mode === 'free' ? 'default' : 'ghost'} aria-pressed={mode === 'free'} onClick={() => chooseMode('free')}>Free Play</Button>
        </div>
        {mode && <div className="welcome-choice-group welcome-environment"><span>CHOOSE ENVIRONMENT</span>
          <Button variant={environment === 'basic' ? 'default' : 'ghost'} aria-pressed={environment === 'basic'} onClick={() => chooseEnvironment('basic')}>Basic · 2D</Button>
          <Button variant={environment === 'advanced' ? 'default' : 'ghost'} aria-pressed={environment === 'advanced'} onClick={() => chooseEnvironment('advanced')}>Advanced · 3D</Button>
        </div>}
        <p className="welcome-experience-note">{!mode ? 'Choose Guided or Free Play to continue.' : !environment ? (mode === 'guided' ? 'Guided mode teaches a representative SCRAM recovery scenario.' : 'Choose Basic for SCRAM recovery or Advanced for independent fault response.') : mode === 'guided' ? 'Guided mode teaches a representative SCRAM recovery scenario.' : environment === 'basic' ? 'Basic free play includes a simulated SCRAM and recovery.' : 'Advanced free play continues operating with independent fault response.'}</p>
      </div>
      <div className="welcome-actions">
        <Button disabled={!ready || !environment} onClick={onEnter}>Take the controls</Button>
        <Button disabled={!ready} variant="ghost" onClick={onDemo}>Watch a startup</Button>
      </div>
    </div>
    <div className="welcome-specs">
      <span>300 MWe · 870 MWt · Gravity-fed safety</span>
    </div>
    <footer className="welcome-footer"><span>Interactive BWRX-300 control room</span></footer>
  </section>;
}

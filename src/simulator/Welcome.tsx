import { useState } from 'react';
import { Atom } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Experience = 'guided-basic' | 'guided-advanced' | 'free-basic' | 'free-advanced';

type WelcomeProps = {
  ready: boolean;
  onEnter: () => void;
  onDemo: () => void;
  onExperience: (experience: Experience) => void;
};

// Keep the landing page text in one place so the JSX below stays readable.
function experienceNote(mode: 'guided' | 'free' | null, environment: 'basic' | 'advanced' | null) {
  if (!mode) return 'Choose Guided or Free Play to continue.';
  if (!environment) {
    return mode === 'guided'
      ? 'Guided mode walks through a SCRAM recovery run.'
      : 'Choose Basic for a simpler fault run or Advanced for more independent response.';
  }
  if (mode === 'guided') return 'Guided mode walks through a SCRAM recovery run.';
  return environment === 'basic'
    ? 'Basic free play includes a SCRAM and recovery.'
    : 'Advanced free play leaves more of the response up to you.';
}

// Intro screen shown before the user enters the live control room.
// It sets the operating mode first so the retained simulator can be configured once.
export function Welcome({ ready, onEnter, onDemo, onExperience }: Readonly<WelcomeProps>) {
  const [mode, setMode] = useState<'guided' | 'free' | null>(null);
  const [environment, setEnvironment] = useState<'basic' | 'advanced' | null>(null);

  const chooseMode = (nextMode: 'guided' | 'free') => {
    setMode(nextMode);
    setEnvironment(null);
  };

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
      <h2>Learn the plant. Keep it stable.</h2>
      <p>This simulator shows how the BWRX-300 turns reactor heat into electricity and how the main safety systems respond during normal operation and faults.</p>
      <div className="welcome-experience" aria-label="Choose simulator experience">
        <div className="welcome-choice-group"><span>CHOOSE EXPERIENCE</span>
          <Button variant={mode === 'guided' ? 'default' : 'ghost'} aria-pressed={mode === 'guided'} onClick={() => chooseMode('guided')}>Guided</Button>
          <Button variant={mode === 'free' ? 'default' : 'ghost'} aria-pressed={mode === 'free'} onClick={() => chooseMode('free')}>Free Play</Button>
        </div>
        {mode && <div className="welcome-choice-group welcome-environment"><span>CHOOSE ENVIRONMENT</span>
          <Button variant={environment === 'basic' ? 'default' : 'ghost'} aria-pressed={environment === 'basic'} onClick={() => chooseEnvironment('basic')}>Basic · 2D</Button>
          <Button variant={environment === 'advanced' ? 'default' : 'ghost'} aria-pressed={environment === 'advanced'} onClick={() => chooseEnvironment('advanced')}>Advanced · 3D</Button>
        </div>}
        <p className="welcome-experience-note">{experienceNote(mode, environment)}</p>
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

import { ArrowUpRight, Atom, Droplets, Gauge, ShieldCheck, Zap } from 'lucide-react';

// Short reference cards shown in the "What am I looking at?" modal.
// Each card links straight to the matching cutaway view.
const systems = [
  { name: 'Reactor & control rods', icon: Atom, part: 'rpv', text: 'The reactor makes heat. 100% control rod insertion is fully shut down; lowering insertion through 80%, 50%, and 20% starts and raises power.' },
  { name: 'Power & the grid', icon: Zap, part: 'turb', text: 'Steam spins a turbine, which drives a generator. Reactor power is heat; electric output is the electricity that reaches the grid.' },
  { name: 'Water & feedwater', icon: Droplets, part: 'cond', text: 'The condenser turns used steam back into water. Feedwater pumps return it to the reactor, keeping the fuel covered and the cycle going.' },
  { name: 'Pressure & alarms', icon: Gauge, part: 'rpv', text: 'Steam pressure rises as the reactor heats up. Green is normal, amber needs attention, and red indicates a protection limit or urgent alarm.' },
  { name: 'Passive safety', icon: ShieldCheck, part: 'ic', text: 'A scram inserts the control rods, but decay heat is still present. The isolation condenser removes that heat without normal pump-driven cooling.' },
];

export function ExhibitHelp() {
  return <div className="help-list">{systems.map(system => <section className="help-item" key={system.name}>
    <system.icon size={25} />
    <div><h3>{system.name}</h3><p>{system.text}</p><a href={`${import.meta.env.BASE_URL}detail?part=${system.part}`} target="_blank" rel="noopener">Explore the cutaway <ArrowUpRight size={14} /></a></div>
  </section>)}</div>;
}

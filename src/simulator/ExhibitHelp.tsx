import { ArrowUpRight, Atom, Droplets, Gauge, ShieldCheck, Zap } from 'lucide-react';

const systems = [
  { name: 'Reactor & control rods', icon: Atom, part: 'rpv', text: 'The reactor makes heat. 100% control rod insertion is fully shut down; lowering insertion through 80%, 50%, and 20% starts and raises power.' },
  { name: 'Power & the grid', icon: Zap, part: 'turb', text: 'Steam spins a turbine, which drives a generator. Reactor power is heat; electric output is the electricity that reaches the grid.' },
  { name: 'Water & feedwater', icon: Droplets, part: 'cond', text: 'The condenser turns used steam back into water. Feedwater pumps return it to the reactor, keeping the fuel covered and the cycle going.' },
  { name: 'Pressure & alarms', icon: Gauge, part: 'rpv', text: 'Steam pressure is like the pressure inside a kettle. Green is normal, amber asks for attention, and red means a protection limit or urgent alarm.' },
  { name: 'Passive safety', icon: ShieldCheck, part: 'ic', text: 'A scram inserts the control rods. Heat still remains. The isolation condenser uses gravity and a water pool to cool the reactor without a pump.' },
];

export function ExhibitHelp() {
  return <div className="help-list">{systems.map(system => <section className="help-item" key={system.name}>
    <system.icon size={25} />
    <div><h3>{system.name}</h3><p>{system.text}</p><a href={`${import.meta.env.BASE_URL}detail?part=${system.part}`} target="_blank" rel="noopener">Explore the cutaway <ArrowUpRight size={14} /></a></div>
  </section>)}</div>;
}

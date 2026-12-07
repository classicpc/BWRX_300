import { createFileRoute } from "@tanstack/react-router";
import { Simulator } from '@/simulator/Simulator';
import markup from '@/simulator/legacy/control.html?raw';
import css from '@/simulator/legacy/main.css?url';

// Main simulator route. The legacy control-room HTML and CSS are loaded here and then
// enhanced by the React wrapper in Simulator.tsx.
export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: 'BWRX-300 | Reactor Control Room' },
      { name: 'description', content: 'Operate a BWRX-300 educational reactor simulator with live plant views, guided startup, grid dispatch, and emergency recovery.' },
      { property: 'og:title', content: 'BWRX-300 | Reactor Control Room' },
      { property: 'og:description', content: 'Take the controls of a small modular reactor in a live educational simulation.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'stylesheet', href: css }],
  }),
  component: () => <Simulator markup={markup} />,
});

import { createFileRoute } from '@tanstack/react-router';
import { Simulator } from '@/simulator/Simulator';
import markup from '@/simulator/legacy/detail.html?raw';

// Separate route for the synchronized cutaway/detail view.
// This keeps the inspection screen available on its own page or second window.
export const Route = createFileRoute('/detail')({
  ssr: false,
  head: () => ({
    meta: [
      { title: 'BWRX-300 | Live Component Inspection' },
      { name: 'description', content: 'Inspect live reactor, turbine, main condenser, and passive isolation condenser cutaways synchronized to the BWRX-300 control room.' },
      { property: 'og:title', content: 'BWRX-300 | Live Component Inspection' },
      { property: 'og:description', content: 'Explore the plant systems through synchronized cutaway views and engineering readouts.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'stylesheet', href: `${import.meta.env.BASE_URL}reactor/detail.css` }],
  }),
  component: () => <Simulator detail markup={markup} />,
});
# BWRX-300 Reactor Simulator

This project is an interactive educational simulator based on the BWRX-300 small modular reactor concept.

The goal of the project is to let a user explore how reactor heat is turned into electricity, how the plant responds during startup and power changes, and how basic safety systems behave during abnormal conditions. The simulator includes a control-room style interface, plant views, guided operation, challenge scenarios, and a synchronized detail view for major systems.

## What the project includes

- a main control-room simulator page
- guided startup / learning flow
- free play and scenario-based runs
- 2D and 3D plant views
- synchronized subsystem detail / cutaway page
- end-of-run debrief summary
- optional browser-generated plant audio

## Tech stack

This project uses:

- React
- TypeScript
- Vite
- TanStack Start / TanStack Router
- Tailwind CSS
- Vitest

## Running the project locally

Make sure you have Node.js and npm installed.

Install dependencies:

```sh
npm install
```

Start the development server:

```sh
npm run dev
```

By default the app runs at:

```text
http://localhost:8080
```

## Available scripts

- `npm run dev` - start the local development server
- `npm run build` - create a production build
- `npm run preview` - preview the production output
- `npm run lint` - run ESLint
- `npm run format` - run Prettier
- `npm test` - run the test suite once
- `npm run test:watch` - run tests in watch mode

## Project structure

### Main folders

- `src/routes/` - application routes
- `src/simulator/` - React-side simulator UI, overlays, scenarios, debrief, and helpers
- `src/simulator/legacy/` - retained simulator HTML and CSS markup
- `public/reactor/` - browser-only simulator engine scripts and assets
- `src/lib/` - shared utility and error-handling code
- `src/test/` - test setup and route tests
- `docs/` - supporting documentation and equations

### Important files

- `src/routes/index.tsx` - main control room route
- `src/routes/detail.tsx` - subsystem detail / cutaway route
- `src/simulator/Simulator.tsx` - React wrapper that connects the legacy simulator to the modern UI
- `public/reactor/js/model.js` - main simulation model
- `public/reactor/js/ui.js` - control-room behavior and interactions
- `public/reactor/js/views.js` - subsystem and plant view logic
- `public/reactor/js/detail.js` - detail-page behavior
- `docs/MASTER_EQUATIONS.md` - equations used in the simulator

## How the simulator is organized

One important part of this project is that it mixes a retained browser-only simulator with a newer React interface.

In practice, that means:

- the underlying plant simulation and legacy control logic live in `public/reactor/`
- the React side adds the welcome flow, help modal, scenarios, debrief, and other exhibit-style UI
- the React wrapper reads state from the simulator and displays only the parts it needs
- the legacy simulator still owns the main plant physics and most direct control interactions

This setup was kept on purpose because the existing simulator logic already handled the core plant behavior, while React made it easier to build a cleaner user-facing experience around it.

## Notes about the simulator design

A few design rules matter for this codebase:

- the retained simulator scripts rely on browser globals, so they are mounted only on client-side routes
- the raw legacy markup is injected once and kept stable so the old DOM listeners are not lost
- the React layer polls simulator state instead of trying to replace the simulator engine
- the detail view is kept as a separate route so subsystem inspection can stay synchronized with the main simulator
- the visual overlays and onboarding flow are handled in React, while the plant behavior remains in the retained simulator code

## Testing

To run the tests:

```sh
npm test
```

The test suite covers route matching and several simulator-side helper behaviors, including guided navigation and scenario logic.

## Deployment

The project includes a GitHub Pages workflow.

For GitHub Pages deployment, the app is built with the repository subpath so it can be hosted correctly under the project URL.

If Pages is being used, make sure the repository settings are configured to deploy from **GitHub Actions**.

## Purpose of the project

This is an educational simulator, not an operational reactor model and not a training or licensing system.

It is meant to help users understand:

- the relationship between reactor power, steam production, and electrical output
- the role of control rods in startup and power changes
- the importance of water inventory and pressure control
- how passive safety and shutdown behavior work at a high level

## Documentation

Useful reference material in this repository:

- `docs/MASTER_EQUATIONS.md`
- `docs/CONTROL_LOOPS.md`

## Final note

This project was built to make a technically themed system easier to explore in an interactive way. The main focus was clarity, usability, and keeping the simulator understandable for a student capstone setting.

## Simulator architecture
- Preserve the imported browser-only simulator engine and DOM controllers under public/reactor and mount their markup through client-only TanStack routes; this retains the source physics, controls, and synchronized component views without running browser globals during SSR.
- Keep a single fixed-step animation loop and one background broadcast interval; registering an interval inside a frame leaks timers.
- Use full-document links between simulator routes to isolate the legacy controllers and their browser listeners.
- Memoize the imported markup independently of React controls; reapplying innerHTML clears the DOM nodes managed by the simulator.
- Preserve the original procedural canvas renderer during migration; replacing it requires a separate scene rewrite and cannot discard source component views.
- Keep exhibit UI, challenge evaluation, debrief export, and optional procedural audio in React modules; the retained engine owns all physics, with React polling only at four updates per second.
- Read scene palette tokens from the nearest museum wrapper in the retained renderer; the introduction and live scene share the same procedural plant rather than a replacement asset.

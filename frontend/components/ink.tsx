/** Worn edges of the ink, used by `blood.css` as `filter: url(#ink-…)`. Render once, first thing in <body>. */
const INKS = [
  { id: "ink-poster", frequency: "0.025 0.0325", seed: 3, scale: 2.4 },
  { id: "ink-1", frequency: "0.055 0.085", seed: 7, scale: 3.6 },
  { id: "ink-2", frequency: "0.055 0.085", seed: 19, scale: 3.6 },
  { id: "ink-3", frequency: "0.055 0.085", seed: 31, scale: 3.6 },
  // For small prints, where the others would eat the letters.
  { id: "ink-fine", frequency: "0.06 0.08", seed: 5, scale: 1.4 },
];

export function InkFilters() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      {INKS.map(({ id, frequency, seed, scale }) => (
        <filter key={id} id={id} x="-8%" y="-25%" width="116%" height="150%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency={frequency} numOctaves={2} seed={seed} result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={scale} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      ))}
    </svg>
  );
}

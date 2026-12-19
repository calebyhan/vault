// The one faint guilloche behind the hero (Visual design: Security paper). A rosette of
// overlapping circles, like the one engraved on a banknote, in intaglio at 14% opacity.
// Circles keep it smooth at any size and tiny in the HTML. Decorative only.

const CIRCLES = 36;
const ORBIT = 34;
const RADIUS = 78;

const centers = Array.from({ length: CIRCLES }, (_, k) => {
  const t = (k / CIRCLES) * Math.PI * 2;
  return { cx: (120 + ORBIT * Math.cos(t)).toFixed(2), cy: (120 + ORBIT * Math.sin(t)).toFixed(2) };
});

export function Guilloche({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 240 240" className={className}>
      <g fill="none" stroke="currentColor" strokeWidth="0.45">
        {centers.map((c, k) => (
          <circle key={k} cx={c.cx} cy={c.cy} r={RADIUS} />
        ))}
      </g>
    </svg>
  );
}

/** Two turns of the wheel, so a digit can spin a full turn before it lands. */
const DIGITS = [..."01234567890123456789"];

/**
 * A number whose digits roll into place when an animation is applied to `.odo__strip`
 * (see globals.css). Each column knows its place from the right (`--c`), so the units
 * spin longest and the number locks in from the left. Without animation it is just the
 * number. Screen readers get the plain text once. `delay` (ms) sets `--od`, for staggering.
 */
export default function Odometer({ value, className, delay }: { value: string; className?: string; delay?: number }) {
  const digitsAfter = (i: number) => [...value.slice(i + 1)].filter((ch) => /\d/.test(ch)).length;
  return (
    <span className={`odo ${className ?? ""}`} style={delay === undefined ? undefined : ({ "--od": `${delay}ms` } as React.CSSProperties)}>
      <span className="sr-only">{value}</span>
      <span className="odo__vis" aria-hidden="true">
        {[...value].map((ch, i) =>
          /\d/.test(ch) ? (
            <span key={i} className="odo__col" style={{ "--c": digitsAfter(i) } as React.CSSProperties}>
              <span className="odo__strip" style={{ "--d": Number(ch) } as React.CSSProperties}>
                {DIGITS.map((d, k) => (
                  <span key={k}>{d}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={i} className="odo__sym">
              {ch}
            </span>
          ),
        )}
      </span>
    </span>
  );
}

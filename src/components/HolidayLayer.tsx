import { useEffect, useMemo, useState } from 'react';

const HOLIDAY_END = '2027-01-11T00:00:00';

function isHolidayActive(): boolean {
  return new Date(HOLIDAY_END).getTime() > Date.now();
}

const SNOWFLAKE_COUNT = window.innerWidth < 640 ? 24 : 48;

export default function HolidayLayer() {
  const [active] = useState(isHolidayActive);

  useEffect(() => {
    document.documentElement.classList.toggle('holiday', active);
    return () => document.documentElement.classList.remove('holiday');
  }, [active]);

  const flakes = useMemo(
    () =>
      Array.from({ length: SNOWFLAKE_COUNT }, (_, i) => ({
        left: `${(i * 97) % 100}%`,
        size: 3 + ((i * 7) % 4),
        duration: 8 + ((i * 13) % 10),
        delay: -((i * 3) % 18),
        drift: ((i % 2) * 2 - 1) * (14 + ((i * 5) % 22)),
      })),
    []
  );

  const bulbs = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        hue: ['--xmas-red', '--xmas-gold', '--xmas-green'][i % 3],
        delay: `${(i * 0.35) % 2.1}s`,
      })),
    []
  );

  if (!active) return null;

  return (
    <>
      <div className="holiday-garland" aria-hidden="true">
        {bulbs.map((b, i) => (
          <span key={i} className="holiday-bulb" style={{ ['--bulb' as string]: `var(${b.hue})`, animationDelay: b.delay }} />
        ))}
      </div>
      <div className="holiday-snow" aria-hidden="true">
        {flakes.map((f, i) => (
          <span
            key={i}
            className="holiday-flake"
            style={{
              left: f.left,
              width: f.size,
              height: f.size,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              ['--drift' as string]: `${f.drift}px`,
            }}
          />
        ))}
      </div>
    </>
  );
}

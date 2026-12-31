// The sidebar as a reservoir: water up to today's minutes along a staff gauge, the budget marked in red.

/** Where the budget stands, as a share of the sidebar's height; the rest above it is room to overflow. */
const LIMIT = 0.86;
const MARKS = 12;

export function Gauge({ used, budget }: { used: number; budget: number }) {
  const level = budget > 0 ? Math.min(1, (used / budget) * LIMIT) : 0.2;
  return (
    <div aria-hidden="true">
      <div className="gauge-water" style={{ transform: `translateY(${(1 - Math.max(0.02, level)) * 100}%)` }} />
      {budget > 0 && (
        <div className="staff">
          {Array.from({ length: MARKS + 1 }, (_, i) => {
            const long = i % 3 === 0;
            const limit = i === MARKS;
            const bottom = `${(i / MARKS) * LIMIT * 100}%`;
            return (
              <span key={i}>
                <i className={limit ? "limit" : long ? "long" : undefined} style={{ bottom }} />
                {long && i > 0 && (
                  <b className={limit ? "limit" : undefined} style={{ bottom }}>
                    {Math.round((budget * i) / MARKS)}
                  </b>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

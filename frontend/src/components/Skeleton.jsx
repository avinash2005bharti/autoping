export function Skeleton({ width = '100%', height = 16, style = {} }) {
  return <div className="skeleton" style={{ width, height, ...style }} />;
}

export function StatsGridSkeleton({ count = 4 }) {
  return (
    <div className="stats-grid">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="stat-card">
          <div className="stat-top">
            <Skeleton width="55%" height={14} />
            <Skeleton width={34} height={34} style={{ borderRadius: 9 }} />
          </div>
          <Skeleton width="40%" height={28} />
          <Skeleton width="70%" height={12} />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }) {
  return (
    <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 12 }}>
          {Array.from({ length: cols }).map((__, cIdx) => (
            <Skeleton key={cIdx} height={16} />
          ))}
        </div>
      ))}
    </div>
  );
}

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { DateTime } from 'luxon';

function CustomTooltip({ active, payload, label, dataKey }) {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0]?.payload;
  const value = payload[0]?.value;

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        padding: '10px 12px',
        boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
        fontSize: 12.5,
      }}
    >
      <div style={{ fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>{label}</div>
      <div style={{ color: '#4f46e5', fontWeight: 600 }}>
        {value !== null && value !== undefined ? `${value} ms` : 'No successful pings'}
      </div>
      {item?.statusCode && (
        <div style={{ color: '#64748b', marginTop: 2 }}>HTTP {item.statusCode}</div>
      )}
      {typeof item?.totalChecks === 'number' && dataKey === 'avgResponseTime' && (
        <div style={{ color: '#64748b', marginTop: 2 }}>
          {item.successfulChecks}/{item.totalChecks} checks succeeded
        </div>
      )}
    </div>
  );
}

export function ResponseTimeChart({
  data = [],
  timeKey = 'timestamp',
  valueKey = 'avgResponseTime',
  range = '24h',
  height = 280,
  emptyMessage = 'No response time data recorded for this period yet.',
}) {
  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: 13.5,
          textAlign: 'center',
          padding: 20,
        }}
      >
        {emptyMessage}
      </div>
    );
  }

  const formatted = data.map((point) => {
    const dt = DateTime.fromJSDate(new Date(point[timeKey]));
    const label =
      range === '24h'
        ? dt.toFormat('HH:mm')
        : dt.toFormat('MMM d HH:mm');
    return {
      ...point,
      label,
    };
  });

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={formatted} margin={{ top: 10, right: 16, left: -8, bottom: 0 }}>
          <defs>
            <linearGradient id="autopingLatencyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.22} />
              <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11.5, fill: '#64748b' }}
            axisLine={false}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tick={{ fontSize: 11.5, fill: '#64748b' }}
            axisLine={false}
            tickLine={false}
            unit=" ms"
          />
          <Tooltip content={<CustomTooltip dataKey={valueKey} />} />
          <Area
            type="monotone"
            dataKey={valueKey}
            stroke="#4f46e5"
            strokeWidth={2.2}
            fillOpacity={1}
            fill="url(#autopingLatencyGrad)"
            connectNulls
            activeDot={{ r: 5, fill: '#4f46e5', stroke: '#fff', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

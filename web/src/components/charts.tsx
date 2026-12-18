'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { money } from '@/lib/format';

const GOOD = '#34d399';
const BAD = '#fb7185';
const GRID = '#1e293b';
const AXIS = '#64748b';
const tooltipStyle = { background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' };

export function BalanceChart({
  points,
  start,
  target,
  floor,
}: {
  points: { n: number; balance: number; time: string }[];
  start: number;
  target?: number | null;
  floor?: number | null;
}) {
  const values = [start, ...points.map((p) => p.balance), ...(target ? [target] : []), ...(floor ? [floor] : [])];
  const pad = (Math.max(...values) - Math.min(...values)) * 0.08 || 50;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={[{ n: 0, balance: start, time: '' }, ...points]} margin={{ top: 8, right: 70, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="n" stroke={AXIS} tick={{ fontSize: 11 }} />
        <YAxis
          stroke={AXIS}
          tick={{ fontSize: 11 }}
          width={64}
          domain={[Math.floor(Math.min(...values) - pad), Math.ceil(Math.max(...values) + pad)]}
          tickFormatter={(v) => money(v, { decimals: 0 })}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v) => [money(Number(v)), 'Balance']}
          labelFormatter={(n) => (n ? `After trade ${n}` : 'Start')}
        />
        {target && <ReferenceLine y={target} stroke={AXIS} strokeDasharray="5 4" label={{ value: 'Target', position: 'right', fill: AXIS, fontSize: 11 }} />}
        <ReferenceLine y={start} stroke={AXIS} strokeDasharray="2 3" label={{ value: 'Start', position: 'right', fill: AXIS, fontSize: 11 }} />
        {floor && <ReferenceLine y={floor} stroke={AXIS} strokeDasharray="5 4" label={{ value: 'Max loss', position: 'right', fill: AXIS, fontSize: 11 }} />}
        <Line type="linear" dataKey="balance" stroke="#60a5fa" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Net P&L per group as diverging bars: green right of zero for profit, red left for loss. */
export function PnlBars({ rows }: { rows: { label: string; sub?: string; net: number; detail?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  const hasPos = rows.some((r) => r.net > 0);
  const hasNeg = rows.some((r) => r.net < 0);
  // Where zero sits across the bar track (0-100%)
  const zero = hasPos && hasNeg ? 50 : hasNeg ? 100 : 0;
  const span = hasPos && hasNeg ? 50 : 100;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const w = (Math.abs(r.net) / max) * span;
        const left = r.net >= 0 ? zero : zero - w;
        return (
          <li key={r.label} className="grid grid-cols-[minmax(7rem,9rem)_1fr_5.5rem] items-center gap-3" title={r.detail}>
            <div className="text-sm leading-tight text-slate-200">
              {r.label}
              {r.sub && <div className="text-xs text-slate-500">{r.sub}</div>}
            </div>
            <div className="relative h-6">
              <div className="absolute inset-y-0 w-px bg-slate-600" style={{ left: `${zero}%` }} />
              <div
                className={`absolute inset-y-0.5 rounded-sm ${r.net >= 0 ? 'bg-emerald-400/80' : 'bg-rose-400/80'}`}
                style={{ left: `${left}%`, width: `${Math.max(w, 0.5)}%` }}
              />
            </div>
            <div className={`text-right text-sm font-medium tabular-nums ${r.net > 0 ? 'text-emerald-400' : r.net < 0 ? 'text-rose-400' : 'text-slate-400'}`}>
              {money(r.net, { sign: true })}
              {r.detail && <div className="text-xs font-normal text-slate-500">{r.detail}</div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Vertical daily P&L bars. */
export function DailyBars({ rows, dailyLimit }: { rows: { label: string; net: number; trades: number }[]; dailyLimit?: number | null }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={rows} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" stroke={AXIS} tick={{ fontSize: 11 }} />
        <YAxis stroke={AXIS} tick={{ fontSize: 11 }} width={56} tickFormatter={(v) => money(v, { decimals: 0 })} domain={[(min: number) => Math.min(min, dailyLimit ? -dailyLimit * 1.1 : min), 'auto']} />
        <ReferenceLine y={0} stroke={AXIS} />
        {dailyLimit && <ReferenceLine y={-dailyLimit} stroke={AXIS} strokeDasharray="5 4" label={{ value: 'Daily loss limit', position: 'insideBottomLeft', fill: AXIS, fontSize: 11 }} />}
        <Tooltip
          cursor={{ fill: '#1e293b' }}
          contentStyle={tooltipStyle}
          formatter={(v, _n, item) => [`${money(Number(v), { sign: true })} · ${(item.payload as { trades: number }).trades} trades`, 'Net']}
        />
        <Bar dataKey="net" isAnimationActive={false} radius={3}>
          {rows.map((r) => (
            <Cell key={r.label} fill={r.net >= 0 ? GOOD : BAD} fillOpacity={0.8} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

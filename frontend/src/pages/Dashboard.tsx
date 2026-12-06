import { CalendarDays, Check, Clock, Eye, Layers, MousePointerClick, Percent, RotateCcw, ShoppingBag, Users, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardHeader, cx, ErrorNote, ExportButtons, PageHeader, Skeleton, Stat } from '../components/ui'
import { api } from '../lib/api'
import { num, pct } from '../lib/format'
import { useAsync } from '../lib/hooks'

const MONTHS = ['Feb', 'Mar', 'May', 'June', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const PRESETS: { label: string; months: string[] }[] = [
  { label: 'All months', months: [] },
  { label: 'Spring (Feb–May)', months: ['Feb', 'Mar', 'May'] },
  { label: 'Summer (Jun–Sep)', months: ['June', 'Jul', 'Aug', 'Sep'] },
  { label: 'Q4 (Oct–Dec)', months: ['Oct', 'Nov', 'Dec'] },
]
const AXIS = { fontSize: 12, fill: '#6b7286' }
const tooltipStyle = { borderRadius: 12, border: '1px solid #e7e9f1', boxShadow: '0 8px 24px -12px rgba(16,24,40,.2)', fontSize: 12 }

export default function Dashboard() {
  const [months, setMonths] = useState<string[]>([])
  const { data: d, error, loading, reload } = useAsync(() => api.dashboard(months.length ? months : undefined), [months.join(',')])
  const toggle = (m: string) => setMonths(cur => cur.includes(m) ? cur.filter(x => x !== m) : [...cur, m])

  return (
    <>
      <PageHeader title="Dashboard" subtitle="How browsing behaviour relates to purchases across 12,330 real sessions from the UCI Online Shoppers dataset."
        actions={<ExportButtons report="dataset-summary" />} />

      <PeriodPicker months={months} setMonths={setMonths} toggle={toggle} />

      {error && <ErrorNote message={error} onRetry={reload} />}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {loading && !d ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[118px] rounded-2xl" />) : d && <>
          <Stat label="Total sessions" value={num(d.kpis.total_sessions)} icon={<Layers className="size-4" />} />
          <Stat label="Purchase sessions" value={num(d.kpis.purchase_sessions)} icon={<ShoppingBag className="size-4" />} tone="buy" />
          <Stat label="Non-purchase" value={num(d.kpis.non_purchase_sessions)} icon={<XCircle className="size-4" />} tone="muted" />
          <Stat label="Conversion rate" value={pct(d.kpis.conversion_rate)} icon={<Percent className="size-4" />} info="base_rate" />
          <Stat label="Avg product pages" value={num(d.kpis.avg_product_pages, 1)} icon={<Eye className="size-4" />} sub="per session" />
          <Stat label="Avg time on products" value={`${num(d.kpis.avg_product_minutes, 1)} min`} icon={<Clock className="size-4" />} sub={`median ${num(d.kpis.median_product_minutes, 1)} min`} />
        </>}
      </div>

      {d && (
        <div className={cx('mt-6 grid gap-6 lg:grid-cols-3 transition-opacity', loading && 'opacity-60')}>
          <Card>
            <CardHeader title="Purchase vs no purchase" subtitle="Share of sessions in the selected period" />
            <div className="relative h-60">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={d.distribution} dataKey="value" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="none">
                    <Cell fill="#0f9f6e" /><Cell fill="#cbd5e1" />
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} formatter={(v) => [num(Number(v)) + ' sessions', '']} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div><p className="tabular font-display text-2xl font-semibold">{pct(d.kpis.conversion_rate)}</p><p className="text-xs text-muted">converted</p></div>
              </div>
            </div>
            <div className="flex justify-center gap-5 pb-5 text-xs text-muted">
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-buy" />Purchase</span>
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-strong" />No purchase</span>
            </div>
          </Card>

          <MonthTimeline data={d.by_month} overall={d.kpis.conversion_rate} />

          <VisitorBreakdown visitors={d.visitors} />

          <Card className="lg:col-span-2">
            <CardHeader title="Product engagement vs purchase" subtitle="Sessions by product pages viewed (bars) and conversion rate in each group (line)" />
            <div className="h-72 px-2 pb-4">
              <ResponsiveContainer>
                <ComposedChart data={d.engagement}>
                  <CartesianGrid vertical={false} stroke="#eef0f6" />
                  <XAxis dataKey="bucket" tick={AXIS} axisLine={false} tickLine={false} label={{ value: 'Product pages viewed', position: 'insideBottom', offset: -2, fontSize: 11, fill: '#94a3b8' }} height={40} />
                  <YAxis yAxisId="l" tick={AXIS} axisLine={false} tickLine={false} width={44} />
                  <YAxis yAxisId="r" orientation="right" tick={AXIS} axisLine={false} tickLine={false} tickFormatter={v => `${Math.round(v * 100)}%`} width={40} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => n === 'conversion_rate' ? [pct(Number(v)), 'Conversion'] : [num(Number(v)), 'Sessions']} labelFormatter={l => `${l} pages`} />
                  <Bar yAxisId="l" dataKey="sessions" fill="#c6cbfd" radius={[6, 6, 0, 0]} maxBarSize={44} />
                  <Line yAxisId="r" dataKey="conversion_rate" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3.5, fill: '#4f46e5' }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader title="Time on product pages vs purchase" subtitle="Conversion rate by time spent on product pages" />
            <div className="h-64 px-2 pb-4">
              <ResponsiveContainer>
                <BarChart data={d.time_distribution}>
                  <CartesianGrid vertical={false} stroke="#eef0f6" />
                  <XAxis dataKey="bucket" tick={AXIS} axisLine={false} tickLine={false} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={v => `${Math.round(v * 100)}%`} width={44} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v) => [pct(Number(v)), 'Conversion']} />
                  <Bar dataKey="conversion_rate" fill="#6366f1" radius={[6, 6, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card>
            <CardHeader title="What the model relies on" info="shap" subtitle="Permutation importance on held-out test sessions (drop in average precision when an input is shuffled)" />
            <div className="space-y-4 px-5 pb-5">
              {[...d.feature_importance].sort((a, b) => b.importance - a.importance).map(f => {
                const max = Math.max(...d.feature_importance.map(x => x.importance))
                return (
                  <div key={f.feature}>
                    <div className="mb-1.5 flex justify-between text-sm"><span className="font-medium">{f.label}</span><span className="tabular text-muted">{f.importance.toFixed(3)}</span></div>
                    <div className="h-2.5 rounded-full bg-subtle-2"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-violet-500" style={{ width: `${(f.importance / max) * 100}%` }} /></div>
                  </div>
                )
              })}
              <p className="text-[11px] text-faint">Computed once on the full test split; not affected by the period filter.</p>
            </div>
          </Card>
        </div>
      )}
    </>
  )
}

type ByMonth = { month: string; sessions: number; purchases: number; conversion_rate: number }

/** Period filter: quick presets plus a month strip that previews each month's volume and conversion. */
function PeriodPicker({ months, setMonths, toggle }: { months: string[]; setMonths: (m: string[]) => void; toggle: (m: string) => void }) {
  const all = useAsync(() => api.dashboard(), [])
  const by = new Map((all.data?.by_month ?? []).map(m => [m.month, m]))
  const peak = Math.max(1, ...[...by.values()].map(m => m.sessions))
  const sel = months.length ? months : MONTHS
  const total = sel.reduce((t, m) => t + (by.get(m)?.sessions ?? 0), 0)
  return (
    <Card className="mb-6 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink"><span className="grid size-8 place-items-center rounded-xl bg-brand-50 text-brand-600"><CalendarDays className="size-4" /></span>Period</span>
        <div className="glass-pill flex flex-wrap gap-1 p-1" role="group" aria-label="Period presets">
          {PRESETS.map(p => {
            const active = p.months.join() === months.join()
            return <button key={p.label} onClick={() => setMonths(p.months)} aria-pressed={active}
              className={cx('rounded-full px-3 py-1.5 text-xs font-medium transition-colors', active ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'text-muted hover:bg-white/40 hover:text-ink dark:hover:bg-white/10')}>{p.label}</button>
          })}
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs text-muted">
          <span className="tabular"><b className="text-ink">{sel.length}</b> of {MONTHS.length} months · <b className="text-ink">{num(total)}</b> sessions</span>
          {months.length > 0 && <button onClick={() => setMonths([])} className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-subtle-2 hover:text-ink"><RotateCcw className="size-3" />Reset</button>}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-10" role="group" aria-label="Months">
        {MONTHS.map(m => {
          const r = by.get(m), on = months.includes(m), inSel = !months.length || on
          return (
            <button key={m} onClick={() => toggle(m)} aria-pressed={on} title={r ? `${m}: ${num(r.sessions)} sessions, ${pct(r.conversion_rate)} converted` : m}
              className={cx('group relative flex flex-col items-center gap-1.5 rounded-2xl border px-1 pb-2 pt-2.5 transition-all duration-200',
                on ? 'border-brand-500/70 bg-brand-500/15 shadow-[0_6px_20px_-10px_rgba(79,70,229,.7)]' : 'border-transparent hover:border-line hover:bg-white/30 dark:hover:bg-white/5')}>
              {on && <Check className="absolute right-1.5 top-1.5 size-3 text-brand-600" />}
              <span className="flex h-12 w-full items-end justify-center">
                <span className={cx('w-5 rounded-md transition-all duration-500', inSel ? 'bg-gradient-to-t from-brand-600 to-violet-400' : 'bg-strong/60')}
                  style={{ height: r ? `${Math.max(8, (r.sessions / peak) * 100)}%` : '8%' }} />
              </span>
              <span className={cx('text-xs font-semibold', inSel ? 'text-ink' : 'text-faint')}>{m}</span>
              <span className={cx('tabular text-[10px]', inSel ? 'text-emerald-600' : 'text-faint')}>{r ? pct(r.conversion_rate) : '–'}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-[11px] text-faint">Bar height: sessions · green: conversion rate. Click months to combine them. The dataset has no January or April records.</p>
    </Card>
  )
}

/** Monthly trend with a metric switch, an average reference and a month inspector. */
function MonthTimeline({ data, overall }: { data: ByMonth[]; overall: number }) {
  const metrics = [
    { key: 'sessions', label: 'Sessions', icon: <Users className="size-4" />, color: '#6366f1', total: num(data.reduce((t, m) => t + m.sessions, 0)), fmt: (v: number) => num(v) },
    { key: 'purchases', label: 'Purchases', icon: <ShoppingBag className="size-4" />, color: '#0f9f6e', total: num(data.reduce((t, m) => t + m.purchases, 0)), fmt: (v: number) => num(v) },
    { key: 'conversion_rate', label: 'Conversion', icon: <MousePointerClick className="size-4" />, color: '#a855f7', total: pct(overall), fmt: (v: number) => pct(v) },
  ] as const
  const [mi, setMi] = useState(0)
  const [avg, setAvg] = useState(true)
  const [idx, setIdx] = useState(data.length - 1)
  useEffect(() => setIdx(i => Math.min(Math.max(0, i), data.length - 1)), [data.length])
  const m = metrics[mi]
  const vals = data.map(r => r[m.key])
  const mean = m.key === 'conversion_rate' ? overall : vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length)
  const cur = data[Math.min(idx, data.length - 1)]
  return (
    <Card className="min-w-0 lg:col-span-2">
      <CardHeader title="Activity by month" subtitle="Pick a metric, then inspect a month." />
      <div className="px-5">
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Chart metric">
          {metrics.map((x, i) => (
            <button key={x.key} onClick={() => setMi(i)} aria-pressed={mi === i}
              className={cx('rounded-2xl border p-3 text-left transition-all', mi === i ? 'border-transparent text-white shadow-lg' : 'border-line bg-white/25 hover:bg-white/45 dark:bg-white/5 dark:hover:bg-white/10')}
              style={mi === i ? { background: `linear-gradient(135deg, ${x.color}, ${x.color}cc)`, boxShadow: `0 10px 24px -12px ${x.color}` } : undefined}>
              <span className={cx('flex items-center gap-2 text-xs font-semibold', mi !== i && 'text-muted')}>{x.icon}{x.label}</span>
              <span className="tabular mt-1 block font-display text-2xl font-semibold">{x.total}</span>
            </button>
          ))}
        </div>
        <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-muted">
          <input type="checkbox" checked={avg} onChange={e => setAvg(e.target.checked)} className="size-4 accent-brand-600" />Show period average</label>
      </div>
      <div className="h-64 px-2">
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 0 }} onClick={(e: { activeTooltipIndex?: number | string | null }) => { if (e?.activeTooltipIndex != null) setIdx(Number(e.activeTooltipIndex)) }}>
            <defs><linearGradient id="mt-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={m.color} stopOpacity={0.35} /><stop offset="100%" stopColor={m.color} stopOpacity={0.02} /></linearGradient></defs>
            <CartesianGrid vertical={false} stroke="#eef0f6" strokeDasharray="4 4" />
            <XAxis dataKey="month" tick={AXIS} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS} axisLine={false} tickLine={false} width={48} tickFormatter={v => m.key === 'conversion_rate' ? `${Math.round(v * 100)}%` : num(v)} />
            <Tooltip contentStyle={tooltipStyle} formatter={v => [m.fmt(Number(v)), m.label]} />
            {avg && <ReferenceLine y={mean} stroke="#94a3b8" strokeDasharray="5 5" label={{ value: `avg ${m.fmt(mean)}`, position: 'insideTopRight', fontSize: 11, fill: '#94a3b8' }} />}
            {cur && <ReferenceLine x={cur.month} stroke={m.color} strokeDasharray="4 4" />}
            <Area type="monotone" dataKey={m.key} stroke={m.color} strokeWidth={3} fill="url(#mt-fill)" animationDuration={500}
              dot={{ r: 3, fill: m.color, strokeWidth: 0 }} activeDot={{ r: 6, fill: '#fff', stroke: m.color, strokeWidth: 2.5 }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {cur && (
        <div className="mx-5 mb-5 rounded-2xl bg-brand-500/10 px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor="month-scrub" className="text-sm font-semibold">Inspect a month</label>
            <output htmlFor="month-scrub" className="tabular text-sm"><b>{cur.month}</b> · {num(cur.sessions)} sessions · {num(cur.purchases)} purchases · <b className="text-emerald-600">{pct(cur.conversion_rate)}</b> converted</output>
          </div>
          <input id="month-scrub" type="range" min={0} max={data.length - 1} value={Math.min(idx, data.length - 1)} onChange={e => setIdx(Number(e.target.value))}
            aria-valuetext={cur.month} className="mt-1 h-8 w-full cursor-pointer accent-brand-600" disabled={data.length < 2} />
        </div>
      )}
    </Card>
  )
}

/** Visitor types as selectable rows with a highlight panel. */
function VisitorBreakdown({ visitors }: { visitors: { visitor_type: string; sessions: number; purchases: number; conversion_rate: number; avg_pages: number; avg_minutes: number }[] }) {
  const [sel, setSel] = useState<string | null>(null)
  const total = visitors.reduce((t, v) => t + v.sessions, 0)
  const purchases = visitors.reduce((t, v) => t + v.purchases, 0)
  const v = visitors.find(x => x.visitor_type === sel)
  const colors = ['#6366f1', '#0f9f6e', '#f59e0b']
  return (
    <Card className="flex flex-col">
      <CardHeader title="New vs returning visitors" subtitle="Select a visitor type for its details." />
      <div className="flex flex-1 flex-col px-5 pb-5">
        <div className="mb-4 rounded-2xl bg-brand-500/10 p-4" aria-live="polite">
          <p className="text-xs font-semibold text-muted">{v?.visitor_type ?? 'All visitors'}</p>
          <p className="tabular mt-1 font-display text-3xl font-semibold">{pct(v ? v.conversion_rate : purchases / Math.max(1, total))}</p>
          <p className="tabular text-xs text-muted">{v ? `${num(v.sessions)} sessions (${pct(v.sessions / total)}) · ${num(v.avg_pages, 1)} pages · ${num(v.avg_minutes, 1)} min avg` : `conversion across ${num(total)} sessions`}</p>
        </div>
        <div className="space-y-1" role="group" aria-label="Visitor types">
          {visitors.map((x, i) => (
            <button key={x.visitor_type} onClick={() => setSel(sel === x.visitor_type ? null : x.visitor_type)} aria-pressed={sel === x.visitor_type}
              className={cx('w-full rounded-xl px-2.5 py-2 text-left transition-colors', sel === x.visitor_type ? 'bg-white/50 dark:bg-white/10' : 'hover:bg-white/30 dark:hover:bg-white/5')}>
              <span className="flex justify-between text-sm"><span className="flex items-center gap-2 font-medium"><i className="size-2.5 rounded-full" style={{ background: colors[i % 3] }} />{x.visitor_type}</span><span className="tabular font-semibold">{pct(x.conversion_rate)}</span></span>
              <span className="mt-1.5 block h-2 rounded-full bg-subtle-2"><span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, x.conversion_rate / 0.3 * 100)}%`, background: colors[i % 3] }} /></span>
              <span className="tabular mt-1 block text-[11px] text-muted">{num(x.sessions)} sessions</span>
            </button>
          ))}
        </div>
        <p className="mt-auto pt-3 text-[11px] text-faint">Bar scale: 0–30% conversion.</p>
      </div>
    </Card>
  )
}

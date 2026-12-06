import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import type { Explanation as Exp } from '../lib/api'
import { duration, pct, visitorLabel } from '../lib/format'
import { InfoTip } from './ui'

const fmtValue = (f: string, v: number | string) =>
  f === 'product_time_sec' ? duration(Number(v)) : f === 'visitor_type' ? visitorLabel(String(v)) : String(v)

/** Diverging bars: how each input moved this score away from the average session's score. */
export default function Explanation({ exp, probability }: { exp: Exp; probability: number }) {
  const max = Math.max(0.02, ...exp.contributions.map(c => Math.abs(c.contribution)))
  return (
    <div>
      <div className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-ink">Why this score? <InfoTip term="shap" /></div>
      <p className="mb-4 text-[13px] leading-relaxed text-muted">{exp.summary}</p>
      <div className="space-y-3">
        {exp.contributions.map(c => {
          const w = (Math.abs(c.contribution) / max) * 50
          const up = c.contribution >= 0
          return (
            <div key={c.feature} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_64px] items-center gap-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-ink">{c.label}</p>
                <p className="truncate text-xs text-muted">{fmtValue(c.feature, c.value)}</p>
              </div>
              <div className="relative h-6 rounded-md bg-subtle">
                <div className="absolute inset-y-0 left-1/2 w-px bg-strong" />
                <div className={`absolute inset-y-1 rounded ${up ? 'bg-emerald-500/80' : 'bg-rose-400/80'}`}
                  style={{ left: up ? '50%' : `${50 - w}%`, width: `${w}%`, transition: 'width 600ms cubic-bezier(0.23,1,0.32,1), left 600ms cubic-bezier(0.23,1,0.32,1)' }} />
              </div>
              <p className={`tabular flex items-center justify-end gap-0.5 text-xs font-semibold ${up ? 'text-emerald-700' : 'text-rose-600'}`}>
                {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{c.contribution >= 0 ? '+' : '−'}{(Math.abs(c.contribution) * 100).toFixed(1)} pts
              </p>
            </div>
          )
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-subtle px-3 py-2 text-xs text-muted">
        <span>Average session score <b className="tabular text-ink">{pct(exp.baseline)}</b></span>
        <span>+ contributions <b className="tabular text-ink">{(exp.contributions.reduce((a, c) => a + c.contribution, 0) * 100).toFixed(1)} pts</b></span>
        <span>= this session <b className="tabular text-ink">{pct(probability)}</b></span>
      </div>
      <p className="mt-2 text-[11px] text-faint">Describes how the model uses its inputs. These are associations, not causes.</p>
    </div>
  )
}

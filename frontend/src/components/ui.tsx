import { clsx } from 'clsx'
import { Download, Info, Loader2, X } from 'lucide-react'
import { useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { toast } from 'sonner'
import { downloadReport, type ReportName } from '../lib/api'
import { GLOSSARY, pct } from '../lib/format'

export const cx = clsx

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('card', className)} {...rest}>{children}</div>
}

export function CardHeader({ title, subtitle, action, info }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; info?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
      <div>
        <h3 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">{title}{info && <InfoTip term={info} />}</h3>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
export function Button({ variant = 'primary', loading, className, children, icon, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; icon?: ReactNode }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-indigo-500/25 hover:brightness-110 hover:shadow-indigo-500/40',
    secondary: 'bg-surface/60 backdrop-blur-md text-ink border border-line hover:bg-surface hover:border-strong',
    ghost: 'text-muted hover:text-ink hover:bg-subtle-2',
    danger: 'bg-rose-600 text-white hover:bg-rose-700',
  }
  return (
    <button {...rest} disabled={rest.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-[background-color,border-color,transform,filter,box-shadow] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-100', styles[variant], className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

const BADGE = {
  buy: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  nobuy: 'bg-subtle-2 text-muted ring-slate-500/15',
  fp: 'bg-orange-50 text-orange-700 ring-orange-600/15',
  fn: 'bg-rose-50 text-rose-700 ring-rose-600/15',
  brand: 'bg-brand-50 text-brand-700 ring-brand-600/15',
  warn: 'bg-amber-50 text-amber-800 ring-amber-600/20',
}
export function Badge({ tone = 'brand', children, className }: { tone?: keyof typeof BADGE; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', BADGE[tone], className)}>{children}</span>
}

export const OutcomeBadge = ({ value, kind = 'actual' }: { value: 0 | 1; kind?: 'actual' | 'predicted' }) =>
  <Badge tone={value ? 'buy' : 'nobuy'}>{kind === 'predicted' ? 'Pred. ' : ''}{value ? 'Purchase' : 'No purchase'}</Badge>

export const ErrorBadge = ({ type }: { type: string | null }) =>
  type === 'false_positive' ? <Badge tone="fp">False positive</Badge>
    : type === 'false_negative' ? <Badge tone="fn">False negative</Badge>
      : <Badge tone="buy">Correct</Badge>

/** Hover/focus tooltip that explains a technical term in plain language. */
export function InfoTip({ term, text, className }: { term?: keyof typeof GLOSSARY | string; text?: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const content = text ?? (term ? GLOSSARY[term] : '')
  if (!content) return null
  return (
    <span className={cx('relative inline-flex', className)} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-describedby={id} aria-label="More information" onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        className="rounded-full text-faint transition-colors hover:text-brand-600 focus-visible:text-brand-600 focus-visible:outline-none">
        <Info className="size-3.5" />
      </button>
      <span role="tooltip" id={id}
        className={cx('pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-xl bg-slate-800 px-3 py-2 text-left text-xs font-normal leading-relaxed text-slate-100 shadow-lg transition-[opacity,transform] duration-150',
          open ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0')}>
        {content}
      </span>
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) { return <div className={cx('skeleton', className)} /> }

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">{icon}</div>
      <p className="font-medium text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-3 font-display text-[28px] font-bold tracking-tight text-ink">
          <span aria-hidden className="h-7 w-1.5 rounded-full bg-gradient-to-b from-blue-500 to-indigo-600" />{title}
        </h1>
        {subtitle && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px] page-in" onClick={onClose} />
      <div className={cx('card glass-strong page-in relative max-h-[90vh] w-full overflow-y-auto', wide ? 'max-w-3xl' : 'max-w-md')}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line px-5 py-4 glass-strong">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-muted hover:bg-subtle-2 hover:text-ink"><X className="size-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function ConfirmDialog({ open, title, body, confirmLabel = 'Confirm', onConfirm, onClose, loading }:
  { open: boolean; title: string; body: string; confirmLabel?: string; onConfirm: () => void; onClose: () => void; loading?: boolean }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-muted">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="danger" onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </div>
    </Modal>
  )
}

/** Animated ring. Marks the decision threshold and the dataset base rate on the track. */
export function ProbabilityRing({ value, threshold, baseRate, size = 184 }: { value: number; threshold: number; baseRate?: number; size?: number }) {
  const [shown, setShown] = useState(0)
  useEffect(() => { const t = requestAnimationFrame(() => setShown(value)); return () => cancelAnimationFrame(t) }, [value])
  const stroke = 14, r = (size - stroke) / 2 - 6, c = 2 * Math.PI * r
  const above = value >= threshold
  const tick = (v: number, color: string, label: string) => {
    const a = v * 2 * Math.PI - Math.PI / 2
    const x1 = size / 2 + (r - stroke / 2 - 3) * Math.cos(a), y1 = size / 2 + (r - stroke / 2 - 3) * Math.sin(a)
    const x2 = size / 2 + (r + stroke / 2 + 3) * Math.cos(a), y2 = size / 2 + (r + stroke / 2 + 3) * Math.sin(a)
    return <line x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: color }} strokeWidth={2.5} strokeLinecap="round"><title>{label}</title></line>
  }
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="block">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: 'var(--subtle-2)' }} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={above ? '#10b37b' : '#6366f1'} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.23, 1, 0.32, 1), stroke 300ms' }} />
        {tick(threshold, 'var(--ink)', `Decision threshold ${pct(threshold)}`)}
        {baseRate !== undefined && tick(baseRate, '#e0793a', `Average purchase rate ${pct(baseRate)}`)}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tabular font-display text-4xl font-semibold tracking-tight text-ink">{(value * 100).toFixed(1)}<span className="text-xl text-muted">%</span></span>
        <span className="mt-0.5 text-xs text-muted">purchase probability</span>
      </div>
    </div>
  )
}

export function Stat({ label, value, sub, icon, info, tone = 'brand' }:
  { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; info?: string; tone?: 'brand' | 'buy' | 'muted' | 'fp' }) {
  const tones = { brand: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-md shadow-indigo-500/30', buy: 'bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-md shadow-emerald-500/30', muted: 'bg-subtle-2 text-faint', fp: 'bg-gradient-to-br from-amber-400 to-orange-600 text-white shadow-md shadow-orange-500/30' }
  return (
    <Card className="lift p-5">
      <div className="flex items-start justify-between">
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted">{label}{info && <InfoTip term={info} />}</p>
        {icon && <span className={cx('grid size-8 place-items-center rounded-xl', tones[tone])}>{icon}</span>}
      </div>
      <p className="tabular mt-3 font-display text-[28px] font-bold tracking-tight text-ink">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </Card>
  )
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="glass-pill inline-flex p-1" role="tablist">
      {options.map(o => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cx('rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors', value === o.value ? 'bg-white/70 dark:bg-white/15 text-ink shadow-sm' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
      <span>{message}</span>
      {onRetry && <Button variant="secondary" onClick={onRetry} className="py-1.5">Retry</Button>}
    </div>
  )
}

/** Download buttons for CSV / PDF reports. */
export function ExportButtons({ report, uploadId, pdf = true }: { report: ReportName; uploadId?: number; pdf?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null)
  const go = async (fmt: 'csv' | 'pdf') => {
    setBusy(fmt)
    try { await downloadReport(report, fmt, uploadId) } catch (e) { toast.error('Export failed', { description: (e as Error).message }) }
    setBusy(null)
  }
  const cls = 'inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle hover:border-strong disabled:opacity-60'
  return (
    <div className="flex items-center gap-1.5">
      {(pdf ? ['csv', 'pdf'] as const : ['csv'] as const).map(f => (
        <button key={f} className={cls} onClick={() => go(f)} disabled={busy !== null} aria-label={`Export ${f.toUpperCase()}`}>
          {busy === f ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4 text-muted" />}{f.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

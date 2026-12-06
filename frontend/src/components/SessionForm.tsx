import { RotateCcw, Sparkles } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { SessionInput, VisitorType } from '../lib/api'
import { Button, cx, InfoTip } from './ui'

export interface FormValues { pages: string; minutes: string; visitor: VisitorType | '' }
export const EMPTY: FormValues = { pages: '', minutes: '', visitor: '' }

export const toValues = (s: SessionInput): FormValues => ({
  pages: String(s.product_pages), minutes: String(+(s.product_time_sec / 60).toFixed(2)), visitor: s.visitor_type,
})

export function validate(v: FormValues): { errors: Partial<Record<keyof FormValues, string>>; input?: SessionInput; warning?: string } {
  const errors: Partial<Record<keyof FormValues, string>> = {}
  const pages = Number(v.pages), minutes = Number(v.minutes)
  if (v.pages.trim() === '') errors.pages = 'Enter how many product pages were viewed.'
  else if (!Number.isFinite(pages) || !Number.isInteger(pages)) errors.pages = 'Use a whole number (e.g. 12).'
  else if (pages < 0) errors.pages = 'Cannot be negative.'
  else if (pages > 1000) errors.pages = 'Maximum is 1,000 pages (the dataset maximum is 705).'
  if (v.minutes.trim() === '') errors.minutes = 'Enter time spent on product pages (0 if none).'
  else if (!Number.isFinite(minutes)) errors.minutes = 'Use a number of minutes (e.g. 15 or 7.5).'
  else if (minutes < 0) errors.minutes = 'Cannot be negative.'
  else if (minutes > 1440) errors.minutes = 'Maximum is 1,440 minutes (24 hours).'
  if (!errors.pages && !errors.minutes && pages === 0 && minutes > 0) errors.minutes = 'Must be 0 when no product pages were viewed.'
  if (!v.visitor) errors.visitor = 'Choose a visitor type.'
  if (Object.keys(errors).length) return { errors }
  const warning = pages > 0 && minutes / pages > 30 ? 'Unusually long time per page (over 30 minutes). Check the value is in minutes.' : undefined
  return { errors, input: { product_pages: pages, product_time_sec: Math.round(minutes * 60 * 10) / 10, visitor_type: v.visitor as VisitorType }, warning }
}

const VISITORS: { value: VisitorType; label: string; desc: string }[] = [
  { value: 'New_Visitor', label: 'New', desc: 'First visit' },
  { value: 'Returning_Visitor', label: 'Returning', desc: 'Visited before' },
  { value: 'Other', label: 'Other', desc: 'Unclassified' },
]

export default function SessionForm({ values, onChange, onSubmit, loading, submitLabel = 'Predict purchase likelihood', compact, onReset }:
  { values: FormValues; onChange: (v: FormValues) => void; onSubmit: (input: SessionInput) => void; loading?: boolean; submitLabel?: string; compact?: boolean; onReset?: () => void }) {
  const [touched, setTouched] = useState(false)
  const { errors, input, warning } = validate(values)
  useEffect(() => { if (values === EMPTY) setTouched(false) }, [values])
  const show = (k: keyof FormValues) => touched && errors[k]

  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (input) onSubmit(input)
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className={cx('grid gap-5', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
        <div>
          <label htmlFor="pages" className="label flex items-center gap-1.5">Product pages viewed
            <InfoTip text="How many product pages (item listings, product details) the visitor opened in this session. Dataset median: 18." /></label>
          <input id="pages" inputMode="numeric" className={cx('input mt-1.5 tabular', show('pages') && 'input-error')} placeholder="e.g. 18"
            value={values.pages} onChange={e => onChange({ ...values, pages: e.target.value })} aria-invalid={!!show('pages')} aria-describedby="pages-msg" />
          <p id="pages-msg" className={cx('mt-1.5 text-xs', show('pages') ? 'text-rose-600' : 'text-muted')}>{show('pages') || 'Whole number, 0 – 1,000'}</p>
        </div>
        <div>
          <label htmlFor="minutes" className="label flex items-center gap-1.5">Time on product pages
            <InfoTip text="Total minutes spent on those product pages. Decimals are fine (7.5 = 7 min 30 s). Dataset median: about 10 minutes." /></label>
          <div className="relative mt-1.5">
            <input id="minutes" inputMode="decimal" className={cx('input tabular pr-16', show('minutes') && 'input-error')} placeholder="e.g. 10"
              value={values.minutes} onChange={e => onChange({ ...values, minutes: e.target.value })} aria-invalid={!!show('minutes')} aria-describedby="minutes-msg" />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted">minutes</span>
          </div>
          <p id="minutes-msg" className={cx('mt-1.5 text-xs', show('minutes') ? 'text-rose-600' : 'text-muted')}>{show('minutes') || '0 – 1,440 minutes'}</p>
        </div>
      </div>
      <fieldset>
        <legend className="label flex items-center gap-1.5">Visitor type
          <InfoTip text="Whether analytics recognised the visitor from an earlier visit. Known at the very start of the session." /></legend>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {VISITORS.map(v => (
            <button type="button" key={v.value} onClick={() => onChange({ ...values, visitor: v.value })} aria-pressed={values.visitor === v.value}
              className={cx('rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color,box-shadow] duration-150',
                values.visitor === v.value ? 'border-brand-500 bg-brand-50 ring-4 ring-brand-100' : 'border-line bg-surface hover:border-strong')}>
              <span className="block text-sm font-medium text-ink">{v.label}</span>
              <span className="block text-[11px] text-muted">{v.desc}</span>
            </button>
          ))}
        </div>
        {show('visitor') && <p className="mt-1.5 text-xs text-rose-600">{errors.visitor}</p>}
      </fieldset>
      {warning && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{warning}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="submit" loading={loading} icon={<Sparkles className="size-4" />} className="flex-1 sm:flex-none">{submitLabel}</Button>
        {onReset && <Button type="button" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => { setTouched(false); onReset() }}>Reset</Button>}
      </div>
    </form>
  )
}

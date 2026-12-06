import { Search, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import SessionDetail from '../components/SessionDetail'
import SessionTable, { type SortKey } from '../components/SessionTable'
import { Card, cx, EmptyState, ErrorNote, ExportButtons, InfoTip, PageHeader } from '../components/ui'
import { api, type ErrorType } from '../lib/api'
import { num, pct } from '../lib/format'
import { useAsync, useDebounced } from '../lib/hooks'

export default function Misclassified({ embedded = false }: { embedded?: boolean }) {
  const [params, setParams] = useSearchParams()
  const type = (params.get('type') as ErrorType) || 'false_positive'
  const [open, setOpen] = useState<string | null>(null)
  const [visitor, setVisitor] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>('probability')
  const [order, setOrder] = useState<'asc' | 'desc'>(type === 'false_positive' ? 'desc' : 'asc')
  const [offset, setOffset] = useState(0)
  const q = useDebounced(search, 250)
  useEffect(() => setOffset(0), [type, visitor, q, sort, order])
  const { data, error, loading, reload } = useAsync(() => api.misclassified({ error_type: type, visitor_type: visitor, search: q, sort, order, limit: 20, offset }), [type, visitor, q, sort, order, offset])
  const onSort = (k: SortKey) => { if (k === sort) setOrder(o => o === 'asc' ? 'desc' : 'asc'); else { setSort(k); setOrder('desc') } }
  const setType = (t: ErrorType) => { setParams(prev => { const n = new URLSearchParams(prev); n.set('type', t); return n }, { replace: true }); setOrder(t === 'false_positive' ? 'desc' : 'asc'); setSort('probability') }

  const tabs: { t: ErrorType; title: string; desc: string; tone: string }[] = [
    { t: 'false_positive', title: 'False positives', desc: 'Predicted purchase, but no purchase happened', tone: 'text-orange-700 bg-orange-50 ring-orange-200' },
    { t: 'false_negative', title: 'False negatives', desc: 'A purchase happened, but the model missed it', tone: 'text-rose-700 bg-rose-50 ring-rose-200' },
  ]

  return (
    <>
      {embedded ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted">Every held-out test session where the prediction did not match what happened. Click a row for the full story.</p><ExportButtons report="misclassified" /></div> :
      <PageHeader title="Misclassified Sessions" subtitle="Every session in the held-out test set where the model’s prediction did not match what actually happened. Click a row for the full story."
        actions={<ExportButtons report="misclassified" />} />}
      <div className="mb-5 grid gap-4 sm:grid-cols-2">
        {tabs.map(x => (
          <div key={x.t} role="button" tabIndex={0} onClick={() => setType(x.t)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setType(x.t)} aria-pressed={type === x.t}
            className={cx('card flex cursor-pointer items-center gap-4 p-5 text-left transition-[box-shadow,border-color] duration-200', type === x.t ? 'border-brand-500 ring-4 ring-brand-100' : 'hover:border-strong')}>
            <span className={cx('tabular grid h-14 min-w-14 place-items-center rounded-2xl px-3 font-display text-xl font-semibold ring-1', x.tone)}>{data ? num(data.counts[x.t]) : '–'}</span>
            <span><span className="flex items-center gap-1.5 font-semibold text-ink">{x.title}<InfoTip term={x.t} /></span><span className="text-sm text-muted">{x.desc}</span></span>
          </div>
        ))}
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 p-4">
          <div className="relative min-w-48 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input className="input pl-9" placeholder="Search session ID…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search misclassified sessions" /></div>
          <select className="input w-auto" value={visitor} onChange={e => setVisitor(e.target.value)} aria-label="Visitor type">
            <option value="">Any visitor</option><option value="New_Visitor">New</option><option value="Returning_Visitor">Returning</option><option value="Other">Other</option></select>
          <select className="input w-auto" value={`${sort}:${order}`} onChange={e => { const [s, o] = e.target.value.split(':'); setSort(s as SortKey); setOrder(o as 'asc' | 'desc') }} aria-label="Sort">
            <option value="probability:desc">Highest probability first</option><option value="probability:asc">Lowest probability first</option>
            <option value="product_pages:desc">Most pages first</option><option value="product_time_sec:desc">Longest time first</option><option value="session_id:asc">Session ID</option>
          </select>
          {data && <span className="text-xs text-muted">Threshold {pct(data.threshold)}</span>}
        </div>
        <p className="mx-4 mb-3 rounded-lg bg-subtle px-3 py-2 text-xs text-muted">
          {type === 'false_positive'
            ? 'Sorted by highest probability first: the model’s most confident false alarms. These sessions browsed heavily but did not buy.'
            : 'Sorted by lowest probability first: the buyers the model least expected. These often have very little product browsing.'}
        </p>
        {error && <div className="px-4 pb-4"><ErrorNote message={error} onRetry={reload} /></div>}
        <SessionTable items={data?.items ?? []} loading={loading} sort={sort} order={order} onSort={onSort} onOpen={setOpen}
          total={data?.total ?? 0} offset={offset} limit={20} onPage={setOffset}
          empty={<EmptyState icon={<ShieldCheck className="size-5" />} title="No sessions match" body="Try clearing the search or visitor filter." />} />
      </Card>
      <SessionDetail id={open} onClose={() => setOpen(null)} />
    </>
  )
}

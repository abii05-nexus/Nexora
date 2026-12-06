import { ArrowRight, Eye, GitCompareArrows, Search, ShoppingBag, Telescope } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import SessionDetail from '../components/SessionDetail'
import SessionTable, { type SortKey } from '../components/SessionTable'
import { Badge, Button, Card, CardHeader, cx, EmptyState, ErrorBadge, ErrorNote, InfoTip, OutcomeBadge, PageHeader, Segmented, Skeleton } from '../components/ui'
import { api, type Sample, type SessionDetail as Detail } from '../lib/api'
import { duration, pct, visitorLabel } from '../lib/format'
import { useAsync, useDebounced } from '../lib/hooks'

type Tab = 'samples' | 'browse' | 'compare'
const CATS = [
  { value: 'all', label: 'All' }, { value: 'high_engagement', label: 'High engagement' }, { value: 'low_engagement', label: 'Low engagement' },
  { value: 'new_visitor', label: 'New visitors' }, { value: 'returning_visitor', label: 'Returning visitors' },
  { value: 'purchased', label: 'Purchased' }, { value: 'not_purchased', label: 'Not purchased' },
]

export default function Explorer() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'samples'
  const openId = params.get('open')
  const setTab = (t: Tab) => setParams(t === 'samples' ? {} : { tab: t }, { replace: true })
  const setOpen = (id: string | null) => {
    const p = new URLSearchParams(params)
    if (id) p.set('open', id); else p.delete('open')
    setParams(p, { replace: true })
  }

  return (
    <>
      <PageHeader title="Session Explorer" subtitle="Browse real sessions, see what actually happened next to what the model predicted, and send any session to the prediction page."
        actions={<Segmented value={tab} onChange={setTab} options={[
          { value: 'samples', label: 'Sample sessions' }, { value: 'browse', label: 'Browse all' },
          { value: 'compare', label: <span className="flex items-center gap-1.5"><GitCompareArrows className="size-4" />Compare</span> }]} />} />
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs text-muted">
        <span><b className="text-ink">Actual</b> = what really happened in the session.</span>
        <span><b className="text-ink">Predicted</b> = the model’s call at the current threshold <InfoTip term="threshold" className="align-middle" /></span>
        <span className="flex items-center gap-1.5"><ErrorBadge type={null} /> prediction matched reality</span>
      </div>
      {tab === 'samples' && <Samples onOpen={setOpen} />}
      {tab === 'browse' && <Browse onOpen={setOpen} />}
      {tab === 'compare' && <Compare />}
      <SessionDetail id={openId} onClose={() => setOpen(null)} />
    </>
  )
}

function Samples({ onOpen }: { onOpen: (id: string) => void }) {
  const nav = useNavigate()
  const { data, error, loading, reload } = useAsync(() => api.samples(), [])
  const [cat, setCat] = useState('all')
  const items = (data?.items ?? []).filter(s => cat === 'all' || s.category === cat || (cat === 'purchased' && s.actual === 1) || (cat === 'not_purchased' && s.actual === 0))
  const use = (s: Sample) => nav('/predict', { state: { session: s, source: 'sample' } })

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {CATS.map(c => <button key={c.value} onClick={() => setCat(c.value)} className={cx('rounded-full px-3 py-1.5 text-xs font-medium transition-colors', cat === c.value ? 'bg-brand-600 text-white' : 'bg-surface text-muted ring-1 ring-line hover:text-ink')}>{c.label}</button>)}
      </div>
      {error && <ErrorNote message={error} onRetry={reload} />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {loading ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />) : items.map(s => (
          <Card key={s.session_id} className="group flex flex-col p-5 transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_-16px_rgba(79,70,229,0.35)]">
            <div className="flex items-start justify-between gap-2">
              <div><p className="font-semibold text-ink">{s.title}</p><p className="text-xs text-muted">Session {s.session_id} · {s.month} · held-out test</p></div>
              <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl', s.actual ? 'bg-emerald-50 text-emerald-600' : 'bg-subtle-2 text-faint')}><ShoppingBag className="size-4" /></span>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[['Pages', s.product_pages], ['Time', duration(s.product_time_sec)], ['Visitor', visitorLabel(s.visitor_type).replace(' visitor', '')]].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-subtle px-2 py-2"><dt className="text-[11px] text-muted">{k}</dt><dd className="tabular text-sm font-semibold">{v}</dd></div>
              ))}
            </dl>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div><p className="mb-1 text-muted">Actual</p><OutcomeBadge value={s.actual} /></div>
              <div><p className="mb-1 text-muted">Model ({pct(s.probability)})</p><OutcomeBadge value={s.predicted} kind="predicted" /></div>
            </div>
            <div className="mt-3"><ErrorBadge type={s.error_type} /></div>
            <div className="mt-auto flex gap-2 pt-4">
              <Button className="flex-1 py-2" onClick={() => use(s)} icon={<ArrowRight className="size-4" />}>Predict</Button>
              <Button variant="secondary" className="py-2" onClick={() => onOpen(s.session_id)} icon={<Eye className="size-4" />}>Details</Button>
            </div>
          </Card>
        ))}
      </div>
      {!loading && !items.length && <Card><EmptyState icon={<Telescope className="size-5" />} title="No samples in this category" /></Card>}
    </>
  )
}

function Browse({ onOpen }: { onOpen: (id: string) => void }) {
  const [split, setSplit] = useState<'test' | 'all'>('test')
  const [outcome, setOutcome] = useState('')
  const [visitor, setVisitor] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>('session_id')
  const [order, setOrder] = useState<'asc' | 'desc'>('asc')
  const [offset, setOffset] = useState(0)
  const q = useDebounced(search, 250)
  useEffect(() => setOffset(0), [split, outcome, visitor, q, sort, order])
  const { data, error, loading, reload } = useAsync(() => api.sessions({ split, outcome, visitor_type: visitor, search: q, sort, order, limit: 20, offset }), [split, outcome, visitor, q, sort, order, offset])
  const onSort = (k: SortKey) => { if (k === sort) setOrder(o => o === 'asc' ? 'desc' : 'asc'); else { setSort(k); setOrder(k === 'session_id' ? 'asc' : 'desc') } }

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 p-4">
        <div className="relative min-w-48 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input className="input pl-9" placeholder="Search session ID…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search sessions" /></div>
        <select className="input w-auto" value={split} onChange={e => setSplit(e.target.value as 'test' | 'all')} aria-label="Data split">
          <option value="test">Held-out test sessions</option><option value="all">All sessions (incl. training)</option></select>
        <select className="input w-auto" value={outcome} onChange={e => setOutcome(e.target.value)} aria-label="Outcome">
          <option value="">Any outcome</option><option value="purchase">Purchased</option><option value="no_purchase">No purchase</option></select>
        <select className="input w-auto" value={visitor} onChange={e => setVisitor(e.target.value)} aria-label="Visitor type">
          <option value="">Any visitor</option><option value="New_Visitor">New</option><option value="Returning_Visitor">Returning</option><option value="Other">Other</option></select>
      </div>
      {split === 'all' && <p className="mx-4 mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Training/validation sessions were seen during development, so their predictions are not a fair test. Use held-out sessions to judge the model.</p>}
      {error && <div className="px-4 pb-4"><ErrorNote message={error} onRetry={reload} /></div>}
      <SessionTable items={data?.items ?? []} loading={loading} sort={sort} order={order} onSort={onSort} onOpen={onOpen} showSplit
        total={data?.total ?? 0} offset={offset} limit={20} onPage={setOffset}
        empty={<EmptyState icon={<Search className="size-5" />} title="No sessions match" body="Try clearing a filter or the search." />} />
    </Card>
  )
}

function Compare() {
  const [ids, setIds] = useState(['', ''])
  const [data, setData] = useState<(Detail | null)[]>([null, null])
  const [busy, setBusy] = useState(false)
  const samples = useAsync(() => api.samples(), [])
  useEffect(() => {
    const s = samples.data?.items
    if (s && s.length > 1 && !ids[0]) { const a = [s[0].session_id, s[2]?.session_id ?? s[1].session_id]; setIds(a); load(a) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples.data])

  async function load(list = ids) {
    const norm = list.map(v => (/^\d+$/.test(v.trim()) ? `S${v.trim().padStart(5, '0')}` : v.trim().toUpperCase()))
    if (norm.some(v => !/^S\d{5}$/.test(v))) { toast.error('Enter two session IDs like S00042'); return }
    setBusy(true)
    try { setData(await Promise.all(norm.map(id => api.session(id)))); setIds(norm) }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  const rows: [string, (d: Detail) => React.ReactNode, ((d: Detail) => number)?][] = [
    ['Product pages viewed', d => d.product_pages, d => d.product_pages],
    ['Time on product pages', d => duration(d.product_time_sec), d => d.product_time_sec],
    ['Visitor type', d => visitorLabel(d.visitor_type)],
    ['Actual outcome', d => <OutcomeBadge value={d.actual} />],
    ['Predicted purchase probability', d => <span className="tabular font-semibold">{pct(d.probability)}</span>, d => d.probability],
    ['Predicted outcome', d => <OutcomeBadge value={d.predicted} kind="predicted" />],
    ['Result', d => <ErrorBadge type={d.error_type} />],
    ['Data split', d => <Badge tone={d.split === 'test' ? 'brand' : 'warn'}>{d.split}</Badge>],
  ]
  const [a, b] = data
  return (
    <Card>
      <CardHeader title="Compare two sessions side by side" subtitle="Enter session IDs (e.g. S00042), or pick from the sample list." />
      <form onSubmit={e => { e.preventDefault(); load() }} className="flex flex-wrap items-end gap-3 px-5 pb-5">
        {[0, 1].map(i => (
          <label key={i} className="min-w-40 flex-1"><span className="label">Session {i === 0 ? 'A' : 'B'}</span>
            <input list="sample-ids" className="input mt-1.5" value={ids[i]} onChange={e => setIds(v => v.map((x, j) => j === i ? e.target.value : x))} placeholder="S00042" /></label>
        ))}
        <datalist id="sample-ids">{samples.data?.items.map(s => <option key={s.session_id} value={s.session_id}>{s.title}</option>)}</datalist>
        <Button type="submit" loading={busy} icon={<GitCompareArrows className="size-4" />}>Compare</Button>
      </form>
      {a && b ? (
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full text-sm">
            <thead><tr className="bg-subtle/70 text-left text-xs text-muted"><th className="px-5 py-2.5 font-medium">Attribute</th><th className="px-5 py-2.5 font-medium">{a.session_id}</th><th className="px-5 py-2.5 font-medium">{b.session_id}</th><th className="px-5 py-2.5 font-medium">Difference (B − A)</th></tr></thead>
            <tbody>
              {rows.map(([label, render, n]) => (
                <tr key={label} className="border-t border-line/70">
                  <td className="px-5 py-3 text-muted">{label}</td><td className="px-5 py-3">{render(a)}</td><td className="px-5 py-3">{render(b)}</td>
                  <td className="tabular px-5 py-3 text-muted">{n ? (label.includes('probability') ? `${((n(b) - n(a)) * 100).toFixed(1)} pts` : label.includes('Time') ? `${n(b) - n(a) >= 0 ? '+' : '−'}${duration(Math.abs(n(b) - n(a)))}` : `${n(b) - n(a) >= 0 ? '+' : ''}${n(b) - n(a)}`) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="border-t border-line p-5"><Skeleton className="h-48" /></div>}
    </Card>
  )
}

import { ArrowRight, FlaskConical, GitCompareArrows, History as HistoryIcon, Minus, Plus, RotateCcw, Save, Trash2, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import Explanation from '../components/Explanation'
import SessionForm, { EMPTY, toValues, type FormValues } from '../components/SessionForm'
import { Badge, Button, Card, CardHeader, ConfirmDialog, cx, EmptyState, ErrorNote, ExportButtons, InfoTip, OutcomeBadge, PageHeader, ProbabilityRing, Segmented, Skeleton } from '../components/ui'
import { api, type HistoryItem, type Prediction, type Session, type SessionInput, type VisitorType } from '../lib/api'
import { dateTime, duration, pct, visitorLabel } from '../lib/format'
import { useAsync, useDebounced } from '../lib/hooks'

type Tab = 'predict' | 'whatif' | 'history'

export default function Predict() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'predict'
  const setTab = (t: Tab) => setParams(t === 'predict' ? {} : { tab: t }, { replace: true })
  const loc = useLocation()
  const nav = useNavigate()
  const incoming = (loc.state as { session?: Session; source?: string } | null)?.session

  const [values, setValues] = useState<FormValues>(incoming ? toValues(incoming) : EMPTY)
  const [origin, setOrigin] = useState<Session | null>(incoming ?? null)
  const [result, setResult] = useState<Prediction | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (input: SessionInput, src?: Session | null) => {
    setLoading(true); setError(null)
    try {
      const p = await api.predict({ ...input, source: src ? 'sample' : 'custom', session_id: src?.session_id ?? null })
      setResult(p)
      toast.success(`Scored: ${pct(p.probability)} purchase probability`, { description: 'Saved to prediction history' })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg); toast.error('Prediction failed', { description: msg })
    } finally { setLoading(false) }
  }, [])

  // Arriving from a sample/session: prefill and score immediately.
  useEffect(() => {
    if (incoming) {
      run({ product_pages: incoming.product_pages, product_time_sec: incoming.product_time_sec, visitor_type: incoming.visitor_type }, incoming)
      nav(loc.pathname + loc.search, { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onChange = (v: FormValues) => {
    setValues(v)
    if (origin) setOrigin(null) // values edited -> no longer the original sample
  }

  return (
    <>
      <PageHeader title="Purchase Prediction" subtitle="Score a session with the trained model, see why it scored that way, and test how the score responds to different inputs."
        actions={<Segmented value={tab} onChange={setTab} options={[
          { value: 'predict', label: <span className="flex items-center gap-1.5"><FlaskConical className="size-4" />Predict</span> },
          { value: 'whatif', label: <span className="flex items-center gap-1.5"><Wand2 className="size-4" />What-if</span> },
          { value: 'history', label: <span className="flex items-center gap-1.5"><HistoryIcon className="size-4" />History</span> },
        ]} />} />

      {tab === 'predict' && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card className="self-start">
            <CardHeader title="Session inputs" subtitle="Values known at the end of the session, before any purchase is recorded." />
            <div className="px-5 pb-5">
              {origin && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-700">
                  <span>Loaded from session <b>{origin.session_id}</b></span>
                  <span className="flex items-center gap-1">Actual: <OutcomeBadge value={origin.actual} /></span>
                </div>
              )}
              <SessionForm values={values} onChange={onChange} loading={loading} onSubmit={i => run(i, origin)}
                onReset={() => { setValues(EMPTY); setOrigin(null); setResult(null); setError(null) }} />
              <div className="mt-5 border-t border-line pt-4">
                <p className="mb-2 text-xs font-medium text-muted">Quick fill with an example profile</p>
                <div className="flex flex-wrap gap-2">
                  {[{ l: 'Quick browser', v: { pages: '3', minutes: '1.5', visitor: 'Returning_Visitor' } },
                    { l: 'Engaged returner', v: { pages: '45', minutes: '30', visitor: 'Returning_Visitor' } },
                    { l: 'Engaged newcomer', v: { pages: '30', minutes: '20', visitor: 'New_Visitor' } }].map(x => (
                    <button key={x.l} onClick={() => onChange(x.v as FormValues)} className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted transition-colors hover:border-brand-200 hover:text-brand-700">{x.l}</button>
                  ))}
                  <button onClick={() => nav('/sessions')} className="rounded-lg px-2.5 py-1 text-xs font-medium text-brand-600 hover:underline">Browse real sessions →</button>
                </div>
              </div>
            </div>
          </Card>
          <div>
            {error && <div className="mb-4"><ErrorNote message={error} /></div>}
            {loading && !result && <Card className="p-6"><div className="flex gap-6"><Skeleton className="size-44 rounded-full" /><div className="flex-1 space-y-3"><Skeleton className="h-6 w-1/2" /><Skeleton className="h-4" /><Skeleton className="h-4 w-3/4" /><Skeleton className="h-24" /></div></div></Card>}
            {!loading && !result && !error && (
              <Card><EmptyState icon={<FlaskConical className="size-5" />} title="No prediction yet" body="Enter session values on the left, or pick a real session from the Session Explorer, then click Predict." /></Card>
            )}
            {result && <ResultCard p={result} actual={origin?.actual} loading={loading} onWhatIf={() => setTab('whatif')} />}
          </div>
        </div>
      )}

      {tab === 'whatif' && <WhatIf base={result} values={values} onNeedBase={() => setTab('predict')} />}
      {tab === 'history' && <HistoryView onOpen={h => { setValues(toValues(h)); setOrigin(null); setTab('predict'); run({ product_pages: h.product_pages, product_time_sec: h.product_time_sec, visitor_type: h.visitor_type }) }} />}
    </>
  )
}

function ResultCard({ p, actual, loading, onWhatIf }: { p: Prediction; actual?: 0 | 1; loading: boolean; onWhatIf: () => void }) {
  const above = p.predicted_class === 1
  return (
    <Card className={cx('overflow-hidden transition-opacity', loading && 'opacity-60')}>
      <div className="flex flex-col items-center gap-6 border-b border-line p-6 sm:flex-row sm:items-center">
        <ProbabilityRing value={p.probability} threshold={p.threshold} baseRate={p.base_rate} />
        <div className="flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <Badge tone={above ? 'buy' : 'nobuy'} className="px-3 py-1 text-sm">{p.label}</Badge>
            <Badge tone="brand">{p.likelihood_band} likelihood</Badge>
            {actual !== undefined && <span className="flex items-center gap-1 text-xs text-muted">Actual: <OutcomeBadge value={actual} /></span>}
          </div>
          <p className="mt-3 text-[15px] leading-relaxed text-ink">
            About <b>{Math.round(p.probability * 100)} in 100</b> sessions like this one are estimated to purchase,
            vs. <b>{Math.round(p.base_rate * 100)} in 100</b> on average.
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted sm:justify-start">
            <span className="flex items-center gap-1"><i className="h-2.5 w-0.5 rounded bg-ink" />Threshold {pct(p.threshold)} <InfoTip term="threshold" /></span>
            <span className="flex items-center gap-1"><i className="h-2.5 w-0.5 rounded bg-fp" />Average rate {pct(p.base_rate)} <InfoTip term="base_rate" /></span>
            <span className="flex items-center gap-1">Calibrated probability <InfoTip term="probability" /></span>
          </div>
          <p className="mt-3 rounded-lg bg-subtle px-3 py-2 text-xs leading-relaxed text-muted">{p.caveat}</p>
        </div>
      </div>
      <div className="p-6"><Explanation exp={p.explanation} probability={p.probability} /></div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-subtle/60 px-6 py-3">
        <span className="text-xs text-muted">Model: {p.model_name} · {visitorLabel(p.input.visitor_type)}, {p.input.product_pages} pages, {duration(p.input.product_time_sec)}</span>
        <Button variant="secondary" onClick={onWhatIf} icon={<Wand2 className="size-4" />}>Explore in what-if simulator</Button>
      </div>
    </Card>
  )
}

// ----------------------------------------------------------------------------- What-if
function Stepper({ label, value, onChange, min, max, step, unit, info }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; unit: string; info: string }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, +v.toFixed(2)))
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="label flex items-center gap-1.5">{label}<InfoTip text={info} /></span>
        <div className="flex items-center gap-1">
          <button onClick={() => onChange(clamp(value - step))} className="grid size-7 place-items-center rounded-lg border border-line hover:bg-subtle" aria-label={`Decrease ${label}`}><Minus className="size-3.5" /></button>
          <input value={value} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(clamp(n)) }} className="tabular w-16 rounded-lg border border-line py-1 text-center text-sm" aria-label={label} />
          <button onClick={() => onChange(clamp(value + step))} className="grid size-7 place-items-center rounded-lg border border-line hover:bg-subtle" aria-label={`Increase ${label}`}><Plus className="size-3.5" /></button>
          <span className="w-8 text-xs text-muted">{unit}</span>
        </div>
      </div>
      <input type="range" min={min} max={max} step={step} value={Math.min(value, max)} onChange={e => onChange(Number(e.target.value))} className="w-full accent-brand-600" aria-label={`${label} slider`} />
    </div>
  )
}

function WhatIf({ base, values, onNeedBase }: { base: Prediction | null; values: FormValues; onNeedBase: () => void }) {
  const start: SessionInput = base?.input ?? { product_pages: Number(values.pages) || 20, product_time_sec: (Number(values.minutes) || 10) * 60, visitor_type: (values.visitor || 'Returning_Visitor') as VisitorType }
  const [pages, setPages] = useState(start.product_pages)
  const [minutes, setMinutes] = useState(+(start.product_time_sec / 60).toFixed(1))
  const [visitor, setVisitor] = useState<VisitorType>(start.visitor_type)
  const [original, setOriginal] = useState<Prediction | null>(base)
  const [updated, setUpdated] = useState<Prediction | null>(null)
  const [live, setLive] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const scenario: SessionInput = { product_pages: pages, product_time_sec: Math.round((pages === 0 ? 0 : minutes) * 600) / 10, visitor_type: visitor }
  const debounced = useDebounced(JSON.stringify(scenario), 350)

  const runUpdated = useCallback(async (save = false) => {
    setBusy(true); setErr(null)
    try {
      const s = JSON.parse(debounced) as SessionInput
      const p = await api.predict({ ...s, save_to_history: save, source: 'what-if' })
      setUpdated(p)
      if (save) toast.success('Scenario saved to history')
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }, [debounced])

  // Original: use the last prediction, or score the starting inputs.
  useEffect(() => {
    if (!original) api.predict({ ...start, save_to_history: false, source: 'what-if' }).then(setOriginal).catch(e => setErr(String(e.message ?? e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { if (live) runUpdated(false) }, [debounced, live, runUpdated])

  const reset = () => { setPages(start.product_pages); setMinutes(+(start.product_time_sec / 60).toFixed(1)); setVisitor(start.visitor_type) }
  const diff = original && updated ? updated.probability - original.probability : 0

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <Card className="self-start">
        <CardHeader title="Adjust the scenario" subtitle={base ? 'Starting from your last prediction.' : 'No prediction yet: starting from typical values.'}
          action={!base && <Button variant="ghost" onClick={onNeedBase} className="py-1.5 text-xs">Make a prediction first</Button>} />
        <div className="space-y-6 px-5 pb-5">
          <Stepper label="Product pages viewed" value={pages} onChange={setPages} min={0} max={300} step={1} unit="pages" info="Slider goes to 300; type a value up to 1,000 in the box." />
          <Stepper label="Time on product pages" value={pages === 0 ? 0 : minutes} onChange={setMinutes} min={0} max={240} step={0.5} unit="min" info="Forced to 0 when no product pages are viewed." />
          <div>
            <span className="label">Visitor type</span>
            <div className="mt-2"><Segmented value={visitor} onChange={setVisitor} options={[{ value: 'New_Visitor', label: 'New' }, { value: 'Returning_Visitor', label: 'Returning' }, { value: 'Other', label: 'Other' }]} /></div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <label className="mr-auto flex cursor-pointer items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} className="size-4 accent-brand-600" />Update automatically
            </label>
            {!live && <Button onClick={() => runUpdated(false)} loading={busy} icon={<ArrowRight className="size-4" />}>Run prediction</Button>}
            <Button variant="secondary" onClick={() => runUpdated(true)} icon={<Save className="size-4" />}>Save</Button>
            <Button variant="ghost" onClick={reset} icon={<RotateCcw className="size-4" />}>Reset</Button>
          </div>
        </div>
      </Card>
      <div className="space-y-6">
        {err && <ErrorNote message={err} />}
        <Card className="p-6">
          <div className="grid items-center gap-6 sm:grid-cols-[1fr_auto_1fr]">
            <ScenarioScore title="Original" p={original} />
            <div className={cx('mx-auto rounded-2xl px-4 py-3 text-center', diff > 0.0005 ? 'bg-emerald-50 text-emerald-700' : diff < -0.0005 ? 'bg-rose-50 text-rose-600' : 'bg-subtle text-muted')}>
              <p className="text-[11px] font-medium uppercase tracking-wide">Difference</p>
              <p className="tabular font-display text-2xl font-semibold">{diff >= 0 ? '+' : '−'}{Math.abs(diff * 100).toFixed(1)}<span className="text-sm"> pts</span></p>
            </div>
            <ScenarioScore title="Updated" p={updated} busy={busy} />
          </div>
          <p className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
            This shows how the <b>model’s estimate</b> responds to different inputs. It is not a causal effect: making a visitor view more pages would not necessarily make them more likely to buy.
          </p>
        </Card>
        {updated && <Card className="p-6"><Explanation exp={updated.explanation} probability={updated.probability} /></Card>}
      </div>
    </div>
  )
}

function ScenarioScore({ title, p, busy }: { title: string; p: Prediction | null; busy?: boolean }) {
  return (
    <div className={cx('text-center transition-opacity', busy && 'opacity-60')}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{title}</p>
      {p ? <>
        <p className="tabular mt-1 font-display text-4xl font-semibold">{(p.probability * 100).toFixed(1)}<span className="text-lg text-muted">%</span></p>
        <div className="mt-1"><OutcomeBadge value={p.predicted_class} kind="predicted" /></div>
        <p className="mt-2 text-xs text-muted">{p.input.product_pages} pages · {duration(p.input.product_time_sec)} · {visitorLabel(p.input.visitor_type)}</p>
      </> : <Skeleton className="mx-auto mt-2 h-16 w-28" />}
    </div>
  )
}

// ----------------------------------------------------------------------------- History
function HistoryView({ onOpen }: { onOpen: (h: HistoryItem) => void }) {
  const { data, error, loading, reload } = useAsync(() => api.history(), [])
  const [selected, setSelected] = useState<number[]>([])
  const [confirm, setConfirm] = useState(false)
  const [clearing, setClearing] = useState(false)
  const items = data?.items ?? []
  const pick = (id: number) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s.slice(-1), id])
  const compared = items.filter(i => selected.includes(i.id))

  const clear = async () => {
    setClearing(true)
    try { await api.clearHistory(); toast.success('History cleared'); setSelected([]); reload() } catch (e) { toast.error(String((e as Error).message)) }
    setClearing(false); setConfirm(false)
  }
  const remove = async (id: number) => {
    try { await api.deleteHistory(id); setSelected(s => s.filter(x => x !== id)); reload(); toast('Prediction removed') } catch (e) { toast.error(String((e as Error).message)) }
  }

  return (
    <div className="space-y-6">
      {compared.length === 2 && (
        <Card className="page-in">
          <CardHeader title={<span className="flex items-center gap-2"><GitCompareArrows className="size-4 text-brand-600" />Comparing two predictions</span>}
            action={<Button variant="ghost" onClick={() => setSelected([])} className="py-1.5 text-xs">Clear selection</Button>} />
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            {compared.map(h => (
              <div key={h.id} className="rounded-xl border border-line p-4">
                <p className="text-xs text-muted">#{h.id} · {dateTime(h.created_at)}</p>
                <p className="tabular mt-1 font-display text-3xl font-semibold">{pct(h.probability)}</p>
                <OutcomeBadge value={h.predicted} kind="predicted" />
                <p className="mt-2 text-sm">{h.product_pages} pages · {duration(h.product_time_sec)} · {visitorLabel(h.visitor_type)}</p>
              </div>
            ))}
            <p className="text-sm text-muted sm:col-span-2">Difference: <b className="tabular text-ink">{((compared[1].probability - compared[0].probability) * 100).toFixed(1)} pts</b> (#{compared[1].id} vs #{compared[0].id})</p>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Prediction history" subtitle="Every prediction you run is saved here. Tick two rows to compare them."
          action={<div className="flex items-center gap-2"><ExportButtons report="predictions" />
            <Button variant="secondary" disabled={!items.length} onClick={() => setConfirm(true)} icon={<Trash2 className="size-4" />}>Clear all</Button></div>} />
        {error && <div className="px-5 pb-5"><ErrorNote message={error} onRetry={reload} /></div>}
        {loading && !data ? <div className="space-y-2 px-5 pb-5">{[0, 1, 2].map(i => <Skeleton key={i} className="h-10" />)}</div>
          : !items.length ? <EmptyState icon={<HistoryIcon className="size-5" />} title="No predictions yet" body="Predictions you run will appear here so you can revisit and compare them." />
            : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-y border-line bg-subtle/70 text-left text-xs text-muted">
                    {['', 'Date & time', 'Source', 'Pages', 'Time', 'Visitor', 'Probability', 'Prediction', ''].map((h, i) => <th key={i} className="px-4 py-2.5 font-medium">{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {items.map(h => (
                      <tr key={h.id} className={cx('border-b border-line/70 transition-colors hover:bg-subtle', selected.includes(h.id) && 'bg-brand-50/50')}>
                        <td className="px-4 py-2.5"><input type="checkbox" checked={selected.includes(h.id)} onChange={() => pick(h.id)} className="size-4 accent-brand-600" aria-label={`Select prediction ${h.id}`} /></td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-muted">{dateTime(h.created_at)}</td>
                        <td className="px-4 py-2.5"><Badge tone="brand">{h.source}{h.session_id ? ` · ${h.session_id}` : ''}</Badge></td>
                        <td className="tabular px-4 py-2.5">{h.product_pages}</td>
                        <td className="tabular px-4 py-2.5">{duration(h.product_time_sec)}</td>
                        <td className="px-4 py-2.5">{visitorLabel(h.visitor_type)}</td>
                        <td className="tabular px-4 py-2.5 font-semibold">{pct(h.probability)}</td>
                        <td className="px-4 py-2.5"><OutcomeBadge value={h.predicted} kind="predicted" /></td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <button onClick={() => onOpen(h)} className="rounded-lg px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50">Re-open</button>
                          <button onClick={() => remove(h.id)} className="rounded-lg p-1 text-faint hover:bg-rose-50 hover:text-rose-600" aria-label="Delete"><Trash2 className="size-3.5" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Card>
      <ConfirmDialog open={confirm} title="Clear prediction history?" body={`This permanently deletes all ${items.length} saved predictions. This cannot be undone.`}
        confirmLabel="Delete all" onConfirm={clear} onClose={() => setConfirm(false)} loading={clearing} />
    </div>
  )
}

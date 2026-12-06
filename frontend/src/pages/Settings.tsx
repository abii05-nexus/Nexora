import { RotateCcw, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Card, CardHeader, ConfirmDialog, ErrorNote, InfoTip, PageHeader, Skeleton } from '../components/ui'
import { api } from '../lib/api'
import { dateTime, num, pct } from '../lib/format'
import { useAsync, useDebounced } from '../lib/hooks'

export default function Settings() {
  const s = useAsync(() => api.settings(), [])
  const info = useAsync(() => api.modelInfo(), [])
  const [thr, setThr] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  useEffect(() => { if (s.data && thr === null) setThr(s.data.threshold) }, [s.data, thr])
  const dThr = useDebounced(thr, 200)
  const preview = useAsync(() => (dThr ? api.metrics(dThr) : Promise.resolve(null)), [dThr])

  const save = async () => {
    if (thr === null) return
    setSaving(true)
    try { const r = await api.saveSettings(+thr.toFixed(3)); s.setData(r); toast.success(`Threshold set to ${pct(r.threshold)}`, { description: 'Predictions, metrics and misclassified lists now use it.' }) }
    catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }
  const reset = async () => {
    try { const r = await api.resetSettings(); s.setData(r); setThr(r.threshold); toast.success('Threshold reset to the validated default') } catch (e) { toast.error((e as Error).message) }
  }

  if (s.error) return <ErrorNote message={s.error} onRetry={s.reload} />
  const m = preview.data?.metrics
  const dirty = s.data && thr !== null && Math.abs(thr - s.data.threshold) > 1e-6

  return (
    <>
      <PageHeader title="Settings" subtitle="Configure how the model turns a probability into a yes/no prediction, and manage saved data." />
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="self-start lg:col-span-3">
          <CardHeader title="Decision threshold" info="threshold" subtitle="Sessions scoring at or above the threshold are labelled “predicted purchase”." />
          {!s.data || thr === null ? <div className="px-5 pb-5"><Skeleton className="h-40" /></div> : (
            <div className="px-5 pb-5">
              <div className="flex items-end justify-between">
                <p className="tabular font-display text-4xl font-semibold">{pct(thr)}</p>
                <div className="text-right text-xs text-muted">Validated default <b className="text-ink">{pct(s.data.default_threshold)}</b>{dirty && <Badge tone="warn" className="ml-2">Unsaved</Badge>}</div>
              </div>
              <input type="range" min={0.05} max={0.5} step={0.005} value={thr} onChange={e => setThr(Number(e.target.value))} className="mt-4 w-full accent-brand-600" aria-label="Decision threshold" />
              <div className="flex justify-between text-[11px] text-muted"><span>5% · catch more buyers, more false alarms</span><span>50% · fewer false alarms, miss more buyers</span></div>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[['Precision', m && pct(m.precision), 'precision'], ['Recall', m && pct(m.recall), 'recall'], ['F1', m && m.f1.toFixed(3), 'f1'], ['Flagged sessions', m && num(m.confusion_matrix.tp + m.confusion_matrix.fp), '']].map(([k, v, t]) => (
                  <div key={k} className="rounded-xl bg-subtle p-3"><p className="flex items-center gap-1 text-xs text-muted">{k}{t && <InfoTip term={t as string} />}</p><p className="tabular mt-0.5 text-lg font-semibold">{v ?? '…'}</p></div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted">Preview on held-out test sessions. The default ({pct(s.data.default_threshold)}) was chosen on the separate validation split to maximise F1; tuning it by looking at test results makes those results optimistic.</p>
              <div className="mt-5 flex gap-2">
                <Button onClick={save} loading={saving} disabled={!dirty} icon={<Save className="size-4" />}>Save threshold</Button>
                <Button variant="secondary" onClick={reset} icon={<RotateCcw className="size-4" />}>Reset to default</Button>
              </div>
            </div>
          )}
        </Card>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Model" />
            {info.data ? (
              <dl className="space-y-2 px-5 pb-5 text-sm">
                {[['Algorithm', `${info.data.model_name} (calibrated)`], ['Trained', dateTime(info.data.trained_at)], ['Random seed', info.data.random_seed],
                  ['Inputs', '3: product pages, time on product pages, visitor type'], ['Training sessions', num(info.data.split.train)], ['Test sessions', num(info.data.split.test)]].map(([k, v]) => (
                  <div key={k as string} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
                ))}
                <p className="pt-2 text-xs text-muted">Retrain from the command line with <code className="rounded bg-subtle-2 px-1">python -m app.ml.train</code>. Uploading CSVs never retrains the model.</p>
              </dl>
            ) : <div className="px-5 pb-5"><Skeleton className="h-32" /></div>}
          </Card>
          <Card>
            <CardHeader title="Data" />
            <div className="px-5 pb-5">
              <p className="mb-3 text-sm text-muted">Remove all saved predictions from the history.</p>
              <Button variant="secondary" onClick={() => setConfirmClear(true)} icon={<Trash2 className="size-4" />} className="text-rose-600">Clear prediction history</Button>
            </div>
          </Card>
        </div>
      </div>
      <ConfirmDialog open={confirmClear} title="Clear prediction history?" body="All saved predictions will be permanently deleted. This cannot be undone."
        confirmLabel="Delete all" onClose={() => setConfirmClear(false)} onConfirm={async () => {
          try { await api.clearHistory(); toast.success('Prediction history cleared') } catch (e) { toast.error((e as Error).message) }
          setConfirmClear(false)
        }} />
    </>
  )
}

import { AlertTriangle, CheckCircle2, ExternalLink, FileSpreadsheet, FileUp, Trash2, UploadCloud, XCircle } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Card, CardHeader, ConfirmDialog, cx, EmptyState, ErrorNote, ExportButtons, Modal, PageHeader, Segmented, Skeleton } from '../components/ui'
import { api, ApiError, type UploadReport } from '../lib/api'
import { dateTime, duration, num, pct, visitorLabel } from '../lib/format'
import { useAsync } from '../lib/hooks'

type Tab = 'overview' | 'dictionary' | 'upload'

export default function Dataset() {
  const [tab, setTab] = useState<Tab>('overview')
  return (
    <>
      <PageHeader title="Dataset Management" subtitle="The evaluation dataset, what each input means and when it is known, and a safe place to analyse your own CSV files."
        actions={<Segmented value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview' }, { value: 'dictionary', label: 'Data dictionary' }, { value: 'upload', label: 'Upload CSV' }]} />} />
      {tab === 'overview' && <Overview />}
      {tab === 'dictionary' && <Dictionary />}
      {tab === 'upload' && <Upload />}
    </>
  )
}

function Overview() {
  const { data: d, error, reload } = useAsync(() => api.datasetSummary(), [])
  if (error) return <ErrorNote message={error} onRetry={reload} />
  if (!d) return <Skeleton className="h-96 rounded-2xl" />
  const ns = d.numeric_summary
  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2"><Badge tone="buy">Production · evaluation data</Badge><Badge tone="brand">Read-only</Badge></div>
            <p className="mt-2 font-semibold">{d.source}</p>
            <p className="text-sm text-muted">Real sessions from an online retailer over one year. Used to train and evaluate the model. Never modified by uploads.</p>
          </div>
          <ExportButtons report="dataset-summary" />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-5">
          {[['Rows', num(d.rows)], ['Purchase rate', pct(d.purchase_rate)], ['Missing values', num(d.missing_values)],
            ['Train / val / test', `${num(d.split_counts.train)} / ${num(d.split_counts.validation)} / ${num(d.split_counts.test)}`],
            ['Visitors (R / N / O)', `${num(d.visitor_counts.Returning_Visitor)} / ${num(d.visitor_counts.New_Visitor)} / ${num(d.visitor_counts.Other)}`]].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-subtle p-3"><p className="text-xs text-muted">{k}</p><p className="tabular mt-0.5 font-semibold">{v}</p></div>
          ))}
        </div>
      </Card>
      <Card>
        <CardHeader title="Numeric inputs at a glance" />
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="border-y border-line bg-subtle/70 text-left text-xs text-muted">{['Input', 'Min', '25%', 'Median', '75%', 'Max', 'Mean'].map(h => <th key={h} className="px-5 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {[['Product pages viewed', 'product_pages', (v: number) => num(v)], ['Time on product pages', 'product_time_sec', (v: number) => duration(v)]].map(([label, k, f]) => {
              const s = ns[k as string]; const fmt = f as (v: number) => string
              return <tr key={k as string} className="border-b border-line/70"><td className="px-5 py-3 font-medium">{label as string}</td>{['min', '25%', '50%', '75%', 'max', 'mean'].map(q => <td key={q} className="tabular px-5 py-3">{fmt(s[q])}</td>)}</tr>
            })}
          </tbody>
        </table></div>
      </Card>
      <Card>
        <CardHeader title="Preview" subtitle="First 10 rows of the cleaned evaluation dataset (model inputs + outcome)" />
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="border-y border-line bg-subtle/70 text-left text-xs text-muted">{['Session', 'Split', 'Pages', 'Time', 'Visitor', 'Month', 'Purchased'].map(h => <th key={h} className="px-5 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.preview.map(s => (
            <tr key={s.session_id} className="border-b border-line/70"><td className="px-5 py-2.5 font-medium">{s.session_id}</td><td className="px-5 py-2.5 text-muted">{s.split}</td><td className="tabular px-5 py-2.5">{s.product_pages}</td>
              <td className="tabular px-5 py-2.5">{duration(s.product_time_sec)}</td><td className="px-5 py-2.5">{visitorLabel(s.visitor_type)}</td><td className="px-5 py-2.5">{s.month}</td><td className="px-5 py-2.5">{s.actual ? 'Yes' : 'No'}</td></tr>
          ))}</tbody>
        </table></div>
      </Card>
    </div>
  )
}

function Dictionary() {
  const { data: d, error, reload } = useAsync(() => api.dictionary(), [])
  if (error) return <ErrorNote message={error} onRetry={reload} />
  if (!d) return <Skeleton className="h-96 rounded-2xl" />
  return (
    <div className="space-y-6">
      <Card className="border-brand-200 bg-brand-50/40 p-5">
        <p className="text-sm font-semibold text-brand-700">Intended scoring point</p>
        <p className="mt-1 text-sm text-ink">{d.scoring_point} Every input below is fully known at that moment, and none of them records whether a purchase happened.</p>
        <a href={d.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">Dataset source (UCI) <ExternalLink className="size-3" /></a>
      </Card>
      <Card>
        <CardHeader title="Model inputs and target" />
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="border-y border-line bg-subtle/70 text-left text-xs text-muted">{['Feature', 'Meaning', 'When it becomes available', 'Available at scoring?', 'Could it reveal the outcome?'].map(h => <th key={h} className="px-5 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.features.map(f => (
            <tr key={f.feature} className="border-b border-line/70 align-top">
              <td className="px-5 py-3"><p className="font-medium">{f.label}</p><p className="font-mono text-[11px] text-muted">{f.source_column} → {f.feature}</p></td>
              <td className="max-w-xs px-5 py-3 text-muted">{f.meaning}</td><td className="max-w-xs px-5 py-3 text-muted">{f.available_when}</td>
              <td className="px-5 py-3">{f.available_at_scoring ? <Badge tone="buy"><CheckCircle2 className="size-3" />Yes</Badge> : <Badge tone="fn"><XCircle className="size-3" />No (target)</Badge>}</td>
              <td className="max-w-xs px-5 py-3 text-muted">{f.leakage_risk}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Card>
      <Card>
        <CardHeader title="Columns deliberately excluded" subtitle="Present in the UCI file but not used by the model, and why" />
        <div className="grid gap-3 px-5 pb-5 md:grid-cols-2">
          {Object.entries(d.excluded).map(([k, v]) => (
            <div key={k} className={cx('rounded-xl border p-4', k === 'PageValues' || k === 'Revenue' ? 'border-rose-200 bg-rose-50/50' : 'border-line')}>
              <p className="flex items-center gap-2 font-mono text-sm font-medium">{(k === 'PageValues' || k === 'Revenue') && <AlertTriangle className="size-4 text-rose-500" />}{k}</p>
              <p className="mt-1 text-[13px] text-muted">{v}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

const FIELDS: { key: string; label: string; required: boolean }[] = [
  { key: 'product_pages', label: 'Product pages viewed', required: true },
  { key: 'product_time_sec', label: 'Time on product pages (seconds)', required: true },
  { key: 'visitor_type', label: 'Visitor type', required: true },
  { key: 'purchased', label: 'Purchase outcome (optional)', required: false },
]

function Upload() {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [drag, setDrag] = useState(false)
  const [inspect, setInspect] = useState<Awaited<ReturnType<typeof api.inspectUpload>> | null>(null)
  const [mapping, setMapping] = useState<Record<string, string | null>>({})
  const [busy, setBusy] = useState<'inspect' | 'upload' | null>(null)
  const [err, setErr] = useState<{ msg: string; report?: UploadReport } | null>(null)
  const uploads = useAsync(() => api.uploads(), [])
  const [view, setView] = useState<number | null>(null)
  const [del, setDel] = useState<number | null>(null)

  const pick = async (f: File | undefined) => {
    if (!f) return
    setFile(f); setInspect(null); setErr(null)
    if (!f.name.toLowerCase().endsWith('.csv')) { setErr({ msg: 'Please choose a .csv file.' }); return }
    if (f.size > 5 * 1024 * 1024) { setErr({ msg: 'File is larger than 5 MB.' }); return }
    setBusy('inspect')
    try { const r = await api.inspectUpload(f); setInspect(r); setMapping(r.suggested_mapping) }
    catch (e) { setErr({ msg: (e as Error).message }) } finally { setBusy(null) }
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]) }

  const confirm = async () => {
    if (!file) return
    setBusy('upload'); setErr(null)
    try {
      const r = await api.upload(file, mapping)
      toast.success(`Uploaded ${r.filename}`, { description: `${num(r.report.valid_rows ?? 0)} valid rows · stored separately from evaluation data` })
      setFile(null); setInspect(null); uploads.reload(); setView(r.id)
    } catch (e) {
      const d = e instanceof ApiError ? (e.detail as { report?: UploadReport }) : undefined
      setErr({ msg: (e as Error).message, report: d?.report }); toast.error('Upload failed', { description: (e as Error).message })
    } finally { setBusy(null) }
  }

  const missingRequired = FIELDS.filter(f => f.required && !mapping[f.key])

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
        Uploads are stored as <b>separate analysis datasets</b>. They are scored with the existing model for exploration only. They never replace the evaluation data, retrain the model, or change reported performance.
      </div>
      <Card className="p-5">
        <div onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && input.current?.click()}
          className={cx('flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors', drag ? 'border-brand-500 bg-brand-50' : 'border-line hover:border-brand-200 hover:bg-subtle')}>
          <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">{busy === 'inspect' ? <Skeleton className="size-6" /> : <UploadCloud className="size-6" />}</span>
          <p className="mt-3 font-medium">{file ? file.name : 'Drop a CSV here or click to browse'}</p>
          <p className="mt-1 text-xs text-muted">Up to 5 MB / 50,000 rows. Needs product pages, time on product pages (seconds) and visitor type. UCI column names are detected automatically.</p>
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} data-testid="csv-input" />
        </div>
        <div className="mt-3 flex justify-end">
          <a className="text-xs font-medium text-brand-600 hover:underline" download="nexora_template.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent('product_pages,product_time_sec,visitor_type,purchased\n12,420,Returning_Visitor,FALSE\n48,2310,New_Visitor,TRUE\n')}`}>Download a template CSV</a>
        </div>
        {err && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            <p className="flex items-center gap-2 font-medium"><XCircle className="size-4" />{err.msg}</p>
            {err.report && <ReportList report={err.report} />}
          </div>
        )}
      </Card>

      {inspect && (
        <Card className="page-in">
          <CardHeader title={<span className="flex items-center gap-2"><FileSpreadsheet className="size-4 text-brand-600" />{inspect.filename}</span>} subtitle={`${num(inspect.rows)} rows · ${inspect.columns.length} columns. Check the column mapping, then confirm.`} />
          <div className="grid gap-4 px-5 pb-5 md:grid-cols-4">
            {FIELDS.map(f => (
              <label key={f.key}><span className="label">{f.label}{f.required && <span className="text-rose-500"> *</span>}</span>
                <select className={cx('input mt-1.5', f.required && !mapping[f.key] && 'input-error')} value={mapping[f.key] ?? ''} onChange={e => setMapping(m => ({ ...m, [f.key]: e.target.value || null }))}>
                  <option value="">— not mapped —</option>{inspect.columns.map(c => <option key={c} value={c}>{c}</option>)}
                </select></label>
            ))}
          </div>
          <div className="px-5 pb-5">
            <p className="mb-2 text-sm font-medium">Validation (with suggested mapping)</p>
            <StatusBadge status={inspect.report.status} />
            <ReportList report={inspect.report} />
          </div>
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-xs"><thead><tr className="bg-subtle/70 text-left text-muted">{inspect.columns.map(c => <th key={c} className="whitespace-nowrap px-3 py-2 font-medium">{c}{Object.values(mapping).includes(c) && <Badge tone="brand" className="ml-1">mapped</Badge>}</th>)}</tr></thead>
              <tbody>{inspect.preview.map((r, i) => <tr key={i} className="border-t border-line/70">{inspect.columns.map(c => <td key={c} className={cx('tabular whitespace-nowrap px-3 py-2', (r[c] === null || r[c] === '') && 'bg-amber-50 text-amber-700')}>{r[c] === null ? 'missing' : String(r[c])}</td>)}</tr>)}</tbody></table>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="ghost" onClick={() => { setInspect(null); setFile(null) }}>Cancel</Button>
            <Button onClick={confirm} loading={busy === 'upload'} disabled={missingRequired.length > 0} icon={<FileUp className="size-4" />}>Validate & upload</Button>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Uploaded analysis datasets" subtitle="Kept separate from the production evaluation data" />
        {uploads.loading && !uploads.data ? <div className="px-5 pb-5"><Skeleton className="h-16" /></div>
          : !uploads.data?.items.length ? <EmptyState icon={<UploadCloud className="size-5" />} title="No uploads yet" body="Uploaded CSV files will appear here with their validation status." />
            : <div className="divide-y divide-line border-t border-line">
              {uploads.data.items.map(u => (
                <div key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <FileSpreadsheet className="size-5 text-faint" />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{u.filename}</p><p className="text-xs text-muted">{dateTime(u.created_at)} · {num(u.rows)} valid rows{u.report.skipped_rows ? ` · ${u.report.skipped_rows} skipped` : ''}</p></div>
                  <StatusBadge status={u.status as UploadReport['status']} />
                  <Button variant="secondary" className="py-1.5" onClick={() => setView(u.id)}>View scores</Button>
                  <ExportButtons report="upload" uploadId={u.id} />
                  <button onClick={() => setDel(u.id)} className="rounded-lg p-2 text-faint hover:bg-rose-50 hover:text-rose-600" aria-label="Delete upload"><Trash2 className="size-4" /></button>
                </div>
              ))}
            </div>}
      </Card>
      <ScoredModal id={view} onClose={() => setView(null)} />
      <ConfirmDialog open={del !== null} title="Delete this upload?" body="The uploaded file and its exploratory scores will be removed. The production dataset and model are not affected."
        confirmLabel="Delete" onClose={() => setDel(null)} onConfirm={async () => {
          try { await api.deleteUpload(del!); toast.success('Upload deleted'); uploads.reload() } catch (e) { toast.error((e as Error).message) }
          setDel(null)
        }} />
    </div>
  )
}

function StatusBadge({ status }: { status: UploadReport['status'] }) {
  return status === 'valid' ? <Badge tone="buy"><CheckCircle2 className="size-3" />Valid</Badge>
    : status === 'valid_with_warnings' ? <Badge tone="warn"><AlertTriangle className="size-3" />Valid with warnings</Badge>
      : <Badge tone="fn"><XCircle className="size-3" />Invalid</Badge>
}

function ReportList({ report }: { report: UploadReport }) {
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {report.errors.map(e => <li key={e} className="flex gap-2 text-rose-700"><XCircle className="mt-0.5 size-4 shrink-0" />{e}</li>)}
      {report.warnings.map(w => <li key={w} className="flex gap-2 text-amber-800"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{w}</li>)}
      {report.valid_rows !== undefined && <li className="flex gap-2 text-muted"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />{num(report.valid_rows)} of {num(report.rows ?? 0)} rows pass validation{report.skipped_rows ? ` (${report.skipped_rows} will be skipped)` : ''}.</li>}
    </ul>
  )
}

function ScoredModal({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data, error, loading } = useAsync(() => (id ? api.uploadScored(id) : Promise.resolve(null)), [id])
  return (
    <Modal open={id !== null} onClose={onClose} wide title={data ? `Exploratory scores · ${data.filename}` : 'Exploratory scores'}>
      {loading && <Skeleton className="h-48" />}
      {error && <ErrorNote message={error} />}
      {data && <>
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{data.label}</p>
        <div className="mb-4 grid grid-cols-3 gap-3 text-sm">
          <div className="rounded-xl bg-subtle p-3"><p className="text-xs text-muted">Rows</p><p className="tabular font-semibold">{num(data.rows)}</p></div>
          <div className="rounded-xl bg-subtle p-3"><p className="text-xs text-muted">Flagged as purchase</p><p className="tabular font-semibold">{pct(data.predicted_purchase_rate)}</p></div>
          {data.uploaded_metrics && <div className="rounded-xl bg-subtle p-3"><p className="text-xs text-muted">Precision / recall on upload</p><p className="tabular font-semibold">{pct(data.uploaded_metrics.precision, 0)} / {pct(data.uploaded_metrics.recall, 0)}</p></div>}
        </div>
        <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full text-xs">
          <thead><tr className="bg-subtle text-left text-muted">{Object.keys(data.items[0] ?? {}).map(k => <th key={k} className="px-3 py-2 font-medium">{k}</th>)}</tr></thead>
          <tbody>{data.items.map((r, i) => <tr key={i} className="border-t border-line/70">{Object.entries(r).map(([k, v]) => <td key={k} className="tabular px-3 py-2">{k === 'probability' ? pct(Number(v)) : String(v ?? '')}</td>)}</tr>)}</tbody>
        </table></div>
        {data.rows > data.items.length && <p className="mt-2 text-xs text-muted">Showing first {data.items.length} rows. Export CSV for all.</p>}
      </>}
    </Modal>
  )
}

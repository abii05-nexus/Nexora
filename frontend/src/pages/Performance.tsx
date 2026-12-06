import type React from 'react'
import { CheckCircle2, ChevronRight, Crosshair, Radar, Scale, Target } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Misclassified from './Misclassified'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ComposedChart, Tooltip, XAxis, YAxis } from 'recharts'
import Explanation from '../components/Explanation'
import { Badge, Button, Card, CardHeader, cx, Segmented, ErrorNote, ExportButtons, InfoTip, PageHeader, Skeleton, Stat } from '../components/ui'
import { api, type SessionDetail } from '../lib/api'
import { duration, num, pct, visitorLabel } from '../lib/format'
import { useAsync } from '../lib/hooks'

const AXIS = { fontSize: 12, fill: '#6b7286' }
const tooltipStyle = { borderRadius: 12, border: '1px solid #e7e9f1', fontSize: 12 }

export default function Performance() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'misclassified' ? 'misclassified' : 'overview'
  const setTab = (t: string) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })
  const tabs = <div className="mb-5"><Segmented value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview' }, { value: 'misclassified', label: 'Misclassified sessions' }]} /></div>
  if (tab === 'misclassified') return (
    <>
      <PageHeader title="Model Performance" subtitle="How well the model works on 2,466 held-out test sessions, and where it goes wrong." />
      {tabs}
      <Misclassified embedded />
    </>
  )
  return <Overview tabs={tabs} />
}

function Overview({ tabs }: { tabs: React.ReactNode }) {
  const m = useAsync(() => api.metrics(), [])
  const info = useAsync(() => api.modelInfo(), [])
  // Worked examples: the most confident false positive and the most confident false negative on the test set.
  const examples = useAsync(async () => {
    const [fp, fn] = await Promise.all([
      api.misclassified({ error_type: 'false_positive', sort: 'probability', order: 'desc', limit: 1 }),
      api.misclassified({ error_type: 'false_negative', sort: 'probability', order: 'asc', limit: 1 }),
    ])
    return Promise.all([fp.items[0], fn.items[0]].filter(Boolean).map(s => api.session(s.session_id)))
  }, [])

  if (m.error) return <ErrorNote message={m.error} onRetry={m.reload} />
  const d = m.data, mm = d?.metrics, cm = mm?.confusion_matrix

  return (
    <>
      <PageHeader title="Model Performance" subtitle="How well the model works on 2,466 held-out test sessions it never saw during training, model selection or threshold tuning."
        actions={<ExportButtons report="metrics" />} />
      {tabs}

      {!d || !mm || !cm ? <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div> : <>
        <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="brand">{d.model_name}</Badge><Badge tone="nobuy">Threshold {pct(d.threshold)}</Badge>
          {Math.abs(d.threshold - d.default_threshold) > 1e-6 && <Badge tone="warn">Custom threshold (default {pct(d.default_threshold)})</Badge>}
          <span className="text-xs text-muted">{num(d.train_sessions)} training · {num(d.validation_sessions)} validation · {num(d.test_sessions)} test sessions</span>
        </div>

        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <Stat label="Precision (purchase)" value={pct(mm.precision)} info="precision" icon={<Crosshair className="size-4" />}
            sub={`When it predicts a purchase, it’s right ${Math.round(mm.precision * 10)} times in 10`} />
          <Stat label="Recall (purchase)" value={pct(mm.recall)} info="recall" icon={<Radar className="size-4" />} tone="buy"
            sub={`Catches ${cm.tp} of ${cm.tp + cm.fn} real buyers`} />
          <Stat label="F1 score" value={mm.f1.toFixed(3)} info="f1" icon={<Scale className="size-4" />} tone="muted" sub="Balance of precision & recall" />
          <Stat label="Accuracy" value={pct(mm.accuracy)} info="accuracy" icon={<CheckCircle2 className="size-4" />} tone="muted"
            sub={`Predicting “no purchase” for all = ${pct(1 - d.test_purchase_rate)}`} />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-2">
            <CardHeader title="Confusion matrix" info="confusion_matrix" subtitle="Held-out test sessions, at the current threshold" />
            <div className="px-5 pb-5">
              <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-center text-sm">
                <div /><p className="text-xs font-medium text-muted">Predicted: no purchase</p><p className="text-xs font-medium text-muted">Predicted: purchase</p>
                <p className="self-center text-right text-xs font-medium text-muted [writing-mode:vertical-rl] rotate-180">Actual: no purchase</p>
                <Cell n={cm.tn} label="True negatives" hint="Correctly predicted no purchase" tone="ok" />
                <Cell n={cm.fp} label="False positives" hint="False alarms" tone="fp" />
                <p className="self-center text-right text-xs font-medium text-muted [writing-mode:vertical-rl] rotate-180">Actual: purchase</p>
                <Cell n={cm.fn} label="False negatives" hint="Missed buyers" tone="fn" />
                <Cell n={cm.tp} label="True positives" hint="Buyers caught" tone="ok" />
              </div>
              <p className="mt-4 text-xs leading-relaxed text-muted">Precision = TP ÷ (TP + FP) = {cm.tp} ÷ {cm.tp + cm.fp}. Recall = TP ÷ (TP + FN) = {cm.tp} ÷ {cm.tp + cm.fn}.</p>
            </div>
          </Card>

          <Card className="lg:col-span-3">
            <CardHeader title="In plain language" />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Explainer icon={<Target className="size-4" />} title="Precision: how trustworthy is a “purchase” flag?">
                Out of every <b>100 sessions the model flags</b> as likely buyers, about <b>{Math.round(mm.precision * 100)}</b> actually bought. That is roughly <b>{(mm.precision / d.test_purchase_rate).toFixed(1)}×</b> better than picking sessions at random ({pct(d.test_purchase_rate, 0)} buy).
              </Explainer>
              <Explainer icon={<Radar className="size-4" />} title="Recall: how many buyers does it find?">
                Out of every <b>100 sessions that really bought</b>, the model catches about <b>{Math.round(mm.recall * 100)}</b> and misses about <b>{100 - Math.round(mm.recall * 100)}</b>.
              </Explainer>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-[13px] leading-relaxed text-amber-900 sm:col-span-2">
                <b>Honest read:</b> with only three browsing signals and no leaky variables, the model is a <b>useful but weak</b> signal (ROC AUC {mm.roc_auc.toFixed(2)} <InfoTip term="roc_auc" className="align-middle" />). It ranks sessions better than chance, but many browsing sessions look alike whether or not they end in a purchase. Use scores for prioritising, not for decisions about individual customers.
              </div>
            </div>
          </Card>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Precision–recall trade-off" info="threshold" subtitle="Moving the threshold trades false alarms for missed buyers. Change it in Settings." />
            <div className="h-72 px-2 pb-4">
              <ResponsiveContainer>
                <LineChart data={d.threshold_curve}>
                  <CartesianGrid vertical={false} stroke="#eef0f6" />
                  <XAxis dataKey="threshold" type="number" domain={[0.05, 0.5]} allowDataOverflow tick={AXIS} tickFormatter={v => `${Math.round(v * 100)}%`} axisLine={false} tickLine={false} />
                  <YAxis tick={AXIS} domain={[0, 1]} tickFormatter={v => `${Math.round(v * 100)}%`} axisLine={false} tickLine={false} width={44} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [pct(Number(v)), String(n)]} labelFormatter={l => `Threshold ${pct(Number(l), 0)}`} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <ReferenceLine x={d.threshold} stroke="#2b3245" strokeDasharray="4 4" label={{ value: 'current', fontSize: 11, fill: '#2b3245', position: 'top' }} />
                  <Line dataKey="precision" name="Precision" stroke="#4f46e5" strokeWidth={2.5} dot={false} />
                  <Line dataKey="recall" name="Recall" stroke="#0f9f6e" strokeWidth={2.5} dot={false} />
                  <Line dataKey="f1" name="F1" stroke="#e0793a" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <CardHeader title="Are the probabilities trustworthy?" info="probability" subtitle="Calibration on test sessions: predicted probability vs. the share that actually purchased" />
            <div className="h-72 px-2 pb-4">
              {info.data && (
                <ResponsiveContainer>
                  <ComposedChart data={info.data.calibration.reliability.filter(r => r.sessions >= 10)}>
                    <CartesianGrid stroke="#eef0f6" />
                    <XAxis dataKey="mean_predicted" type="number" domain={[0, 0.5]} tick={AXIS} tickFormatter={v => `${Math.round(v * 100)}%`} axisLine={false} tickLine={false} name="Predicted" />
                    <YAxis dataKey="observed_rate" type="number" domain={[0, 0.5]} tick={AXIS} tickFormatter={v => `${Math.round(v * 100)}%`} axisLine={false} tickLine={false} width={44} name="Observed" />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [n === 'sessions' ? num(Number(v)) : pct(Number(v)), String(n)]} />
                    <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }]} stroke="#cbd5e1" strokeDasharray="4 4" />
                    <Scatter dataKey="observed_rate" name="Observed purchase rate" fill="#4f46e5" line={{ stroke: '#4f46e5', strokeWidth: 2 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
            <p className="px-5 pb-5 text-xs text-muted">Points near the dashed diagonal mean a “30%” score really corresponds to about 30% of such sessions purchasing. Calibrated on the validation split.</p>
          </Card>
        </div>

        <Card className="mt-6">
          <CardHeader title="Model comparison & selection" subtitle={`${info.data?.selection_metric ?? ''}. Candidates trained on the training split, compared on the validation split.`} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-line bg-subtle/70 text-left text-xs text-muted">
                {['Model', 'Avg precision', 'ROC AUC', 'Precision', 'Recall', 'F1', 'Best threshold (raw)'].map(h => <th key={h} className="px-5 py-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {d.model_comparison.map(r => (
                  <tr key={String(r.model)} className={cx('border-b border-line/70', r.model === d.model_name && 'bg-brand-50/50')}>
                    <td className="px-5 py-3 font-medium">{String(r.model)} {r.model === d.model_name && <Badge tone="brand" className="ml-1">Selected</Badge>}</td>
                    {['val_average_precision', 'val_roc_auc', 'val_precision', 'val_recall', 'val_f1', 'val_best_f1_threshold'].map(k => <td key={k} className="tabular px-5 py-3">{Number(r[k]).toFixed(3)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {info.data && <div className="grid gap-3 p-5 text-xs text-muted sm:grid-cols-2 lg:grid-cols-4">
            <p><b className="text-ink">Split:</b> {info.data.split.method}.</p>
            <p><b className="text-ink">Imbalance:</b> {info.data.imbalance_handling}.</p>
            <p><b className="text-ink">Threshold:</b> {info.data.threshold_method} ({pct(info.data.default_threshold)}).</p>
            <p><b className="text-ink">Scoring point:</b> {info.data.scoring_point}</p>
          </div>}
        </Card>

        <h2 className="mb-4 mt-8 text-lg font-semibold">Worked examples of model mistakes</h2>
        <div className="grid gap-6 lg:grid-cols-2">
          {examples.loading ? [0, 1].map(i => <Skeleton key={i} className="h-96 rounded-2xl" />) : examples.data?.map(s => <MistakeStory key={s.session_id} s={s} threshold={d.threshold} />)}
        </div>
      </>}
    </>
  )
}

function Cell({ n, label, hint, tone }: { n: number; label: string; hint: string; tone: 'ok' | 'fp' | 'fn' }) {
  const t = { ok: 'bg-emerald-50 text-emerald-800 ring-emerald-600/10', fp: 'bg-orange-50 text-orange-800 ring-orange-600/15', fn: 'bg-rose-50 text-rose-800 ring-rose-600/15' }[tone]
  return <div className={cx('rounded-xl p-4 ring-1 ring-inset', t)}><p className="tabular font-display text-2xl font-semibold">{num(n)}</p><p className="text-xs font-medium">{label}</p><p className="text-[11px] opacity-75">{hint}</p></div>
}

function Explainer({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-line p-4"><p className="mb-2 flex items-center gap-2 text-sm font-semibold"><span className="grid size-7 place-items-center rounded-lg bg-brand-50 text-brand-600">{icon}</span>{title}</p><p className="text-[13px] leading-relaxed text-muted">{children}</p></div>
}

function MistakeStory({ s, threshold }: { s: SessionDetail; threshold: number }) {
  const nav = useNavigate()
  const fp = s.error_type === 'false_positive'
  const top = s.explanation.contributions[0]
  return (
    <Card className="flex flex-col">
      <CardHeader title={<span className="flex items-center gap-2">{fp ? <Badge tone="fp">False positive</Badge> : <Badge tone="fn">False negative</Badge>} Session {s.session_id}</span>}
        subtitle={fp ? 'The model’s most confident false alarm on the test set' : 'The buyer the model was least expecting on the test set'}
        action={<Button variant="secondary" className="shrink-0 whitespace-nowrap" onClick={() => nav(`/performance?tab=misclassified&type=${s.error_type}`)}>See all {fp ? 'false positives' : 'false negatives'} <ChevronRight className="size-4" /></Button>} />
      <div className="flex-1 space-y-4 px-5 pb-5 text-[13px] leading-relaxed">
        <p className="text-muted">
          A <b className="text-ink">{visitorLabel(s.visitor_type).toLowerCase()}</b> viewed <b className="text-ink">{s.product_pages} product pages</b> for <b className="text-ink">{duration(s.product_time_sec)}</b> in {s.month}.
          The model scored it <b className="text-ink">{pct(s.probability)}</b> ({fp ? 'above' : 'below'} the {pct(threshold)} threshold) and predicted <b className="text-ink">{fp ? 'a purchase' : 'no purchase'}</b>,
          but the visitor <b className="text-ink">{fp ? 'did not buy' : 'did buy'}</b>.
        </p>
        <div className="rounded-xl bg-subtle p-3 text-muted">
          <b className="text-ink">Why it happened:</b>{' '}
          {fp ? <>Sessions with this much product browsing often do end in a purchase, so {top.label.toLowerCase()} pushed the score {top.direction === 'raises' ? 'up' : 'down'} the most ({(top.contribution * 100).toFixed(1)} pts). But long browsing also happens when people compare products, research for later, or abandon a basket. The model cannot see those reasons from three signals.</>
            : <>This buyer’s session looks like a typical non-buyer’s: {s.product_pages <= 5 ? 'very few product pages' : 'modest product browsing'} and {duration(s.product_time_sec)} on product pages. They probably knew what they wanted (or came back to finish an earlier visit), so the browsing signals the model relies on were weak.</>}
        </div>
        <div className="rounded-xl border border-line p-4"><Explanation exp={s.explanation} probability={s.probability} /></div>
      </div>
    </Card>
  )
}

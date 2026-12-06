import { FlaskConical } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { duration, pct, visitorLabel } from '../lib/format'
import { useAsync } from '../lib/hooks'
import Explanation from './Explanation'
import { Badge, Button, ErrorBadge, ErrorNote, InfoTip, Modal, OutcomeBadge, Skeleton } from './ui'

const ERROR_TEXT = {
  false_positive: 'The model scored this session above the threshold, so it predicted a purchase, but the visitor left without buying.',
  false_negative: 'The visitor did buy, but the model scored the session below the threshold and missed it.',
}

export default function SessionDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const nav = useNavigate()
  const { data: s, error, loading, reload } = useAsync(() => (id ? api.session(id) : Promise.resolve(null)), [id])
  return (
    <Modal open={!!id} onClose={onClose} wide title={<span className="flex items-center gap-2">Session {id} {s && <Badge tone={s.split === 'test' ? 'brand' : 'warn'}>{s.split === 'test' ? 'Held-out test' : `${s.split} split`}</Badge>}</span>}>
      {loading && <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-40" /></div>}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {s && !loading && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Product pages', String(s.product_pages)], ['Time on product pages', duration(s.product_time_sec)], ['Visitor type', visitorLabel(s.visitor_type)], ['Month', `${s.month}${s.weekend ? ' · weekend' : ''}`]].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-line p-3"><p className="text-xs text-muted">{k}</p><p className="tabular mt-0.5 font-semibold">{v}</p></div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-subtle p-3"><p className="text-xs text-muted">Actual outcome</p><div className="mt-1"><OutcomeBadge value={s.actual} /></div></div>
            <div className="rounded-xl bg-subtle p-3"><p className="flex items-center gap-1 text-xs text-muted">Model prediction <InfoTip term="threshold" /></p><div className="mt-1 flex items-center gap-2"><OutcomeBadge value={s.predicted} kind="predicted" /><span className="tabular text-sm font-semibold">{pct(s.probability)}</span></div></div>
            <div className="rounded-xl bg-subtle p-3"><p className="text-xs text-muted">Result</p><div className="mt-1"><ErrorBadge type={s.error_type} /></div></div>
          </div>
          {s.error_type && <p className="rounded-xl border border-orange-200 bg-orange-50/60 p-3 text-sm text-orange-900">{ERROR_TEXT[s.error_type]}</p>}
          <p className="text-xs text-muted">{s.note}</p>
          <div className="rounded-2xl border border-line p-4"><Explanation exp={s.explanation} probability={s.probability} /></div>
          <details className="rounded-xl border border-line p-3 text-sm">
            <summary className="cursor-pointer font-medium">Other recorded fields (not used by the model)</summary>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Object.entries(s.context).map(([k, v]) => <div key={k} className="rounded-lg bg-subtle px-3 py-2"><p className="text-xs text-muted">{k}</p><p className="tabular font-medium">{Number(v).toFixed(3)}</p></div>)}
            </div>
            <p className="mt-2 text-xs text-muted">Shown for context only. PageValues is excluded from the model because it is derived from completed transactions.</p>
          </details>
          <div className="flex justify-end">
            <Button icon={<FlaskConical className="size-4" />} onClick={() => { nav('/predict', { state: { session: s, source: 'session' } }); onClose() }}>Open in prediction & what-if</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

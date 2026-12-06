// Browser-only implementation of the Nexora API. Same contract as the FastAPI backend,
// but the model, data, history, settings and uploads all live in the browser.
// Data comes from public/data/*.json, exported from the trained Python model.
import type {
  Dashboard, ErrorType, HistoryItem, Metrics, MetricsPayload, ModelInfo, Prediction, Sample, Session,
  SessionDetail, SessionInput, UploadReport, VisitorType,
} from '../api'
import { ApiError } from '../api'
import { ForestModel, type ModelJson } from './model'

const VISITORS: VisitorType[] = ['New_Visitor', 'Returning_Visitor', 'Other']
const VISITOR_LABELS: Record<string, string> = { New_Visitor: 'New Visitor', Returning_Visitor: 'Returning Visitor', Other: 'Other' }
const SPLITS = ['train', 'validation', 'test'] as const
const MONTHS = ['Feb', 'Mar', 'May', 'June', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const FEATURE_LABELS: Record<string, string> = { product_pages: 'Product pages viewed', product_time_sec: 'Time on product pages', visitor_type: 'Visitor type' }
const LIMITS = { pages: 1000, time: 86400 }

interface Row {
  session_id: string; split: typeof SPLITS[number]; product_pages: number; product_time_sec: number
  visitor_type: VisitorType; purchased: 0 | 1; probability: number; month: string; weekend: boolean
  ctx: Record<string, number>
}

// ----------------------------------------------------------------------------- loading
let loaded: Promise<{ model: ForestModel; meta: any; rows: Row[]; test: Row[] }> | null = null
const dataUrl = (f: string) => `${import.meta.env.BASE_URL}data/${f}`

function load() {
  loaded ??= (async () => {
    const get = async (f: string) => {
      const r = await fetch(dataUrl(f))
      if (!r.ok) throw new ApiError(r.status, `Could not load ${f}`, null)
      return r.json()
    }
    const [m, s, meta] = await Promise.all([get('model.json'), get('sessions.json'), get('meta.json')])
    const rows: Row[] = s.pages.map((_: number, i: number) => ({
      session_id: `S${String(i + 1).padStart(5, '0')}`, split: SPLITS[s.split[i]], product_pages: s.pages[i],
      product_time_sec: s.time[i], visitor_type: VISITORS[s.visitor[i]], purchased: s.y[i], probability: s.p[i],
      month: s.month[i], weekend: !!s.weekend[i],
      ctx: { Administrative: s.admin[i], Informational: s.info[i], BounceRates: s.bounce[i], ExitRates: s.exit[i], PageValues: s.pv[i] },
    }))
    return { model: new ForestModel(m as ModelJson), meta, rows, test: rows.filter(r => r.split === 'test') }
  })()
  loaded.catch(() => { loaded = null })
  return loaded
}

// ----------------------------------------------------------------------------- storage
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`nexora-${k}`); return v ? JSON.parse(v) : d } catch { return d } },
  set(k: string, v: unknown) {
    try { localStorage.setItem(`nexora-${k}`, JSON.stringify(v)) }
    catch { throw new ApiError(507, 'Browser storage is full. Delete some uploads or clear history.', null) }
  },
}
const now = () => new Date().toISOString().replace(/\.\d+Z$/, '+00:00')
function notify(kind: string, title: string, body = '') {
  const items = store.get<any[]>('notifications', [])
  const id = (items[0]?.id ?? 0) + 1
  store.set('notifications', [{ id, created_at: now(), kind, title, body, read: 0 }, ...items].slice(0, 20))
}

async function threshold() { const { meta } = await load(); return store.get<number>('threshold', meta.default_threshold) }

// ----------------------------------------------------------------------------- helpers
function metricsAt(y: number[], p: number[], thr: number): Omit<Metrics, 'average_precision' | 'roc_auc'> {
  let tp = 0, fp = 0, fn = 0, tn = 0
  for (let i = 0; i < y.length; i++) {
    const pred = p[i] >= thr
    if (pred && y[i]) tp++; else if (pred) fp++; else if (y[i]) fn++; else tn++
  }
  const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0
  return { threshold: thr, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    accuracy: (tp + tn) / y.length, confusion_matrix: { tn, fp, fn, tp } }
}

function fmt(r: Row, thr: number): Session {
  const predicted = (r.probability >= thr ? 1 : 0) as 0 | 1
  return {
    session_id: r.session_id, split: r.split, product_pages: r.product_pages, product_time_sec: Math.round(r.product_time_sec * 10) / 10,
    visitor_type: r.visitor_type, actual: r.purchased, probability: Math.round(r.probability * 1e4) / 1e4, predicted,
    error_type: predicted === r.purchased ? null : predicted ? 'false_positive' : 'false_negative', month: r.month, weekend: r.weekend,
  }
}

const band = (p: number) => (p < 0.08 ? 'Low' : p < 0.18 ? 'Around average' : p < 0.3 ? 'Above average' : 'High')

function sortRows<T extends Record<string, any>>(rows: T[], key: string, order: string) {
  const dir = order === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => (a[key] < b[key] ? -dir : a[key] > b[key] ? dir : 0))
}

function quantile(sorted: number[], q: number) {
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function validateInput(x: SessionInput) {
  const errs: string[] = []
  if (!Number.isInteger(x.product_pages) || x.product_pages < 0 || x.product_pages > LIMITS.pages) errs.push('product pages: must be a whole number from 0 to 1000')
  if (!Number.isFinite(x.product_time_sec) || x.product_time_sec < 0 || x.product_time_sec > LIMITS.time) errs.push('product time sec: must be between 0 and 86400 seconds')
  if (!VISITORS.includes(x.visitor_type)) errs.push("visitor type: must be 'New_Visitor', 'Returning_Visitor' or 'Other'")
  if (x.product_pages === 0 && x.product_time_sec > 0) errs.push('product time sec: Time on product pages must be 0 when no product pages were viewed')
  if (errs.length) throw new ApiError(422, errs.join(' · '), null)
}

async function metricsPayload(thr: number): Promise<MetricsPayload> {
  const { meta, test } = await load()
  const y = test.map(r => r.purchased), p = test.map(r => r.probability)
  const m = { ...metricsAt(y, p, thr), average_precision: meta.test_metrics.average_precision, roc_auc: meta.test_metrics.roc_auc }
  const curve = Array.from({ length: 19 }, (_, i) => +(0.05 + i * 0.05).toFixed(2)).map(c => {
    const cm = metricsAt(y, p, c); return { threshold: c, precision: cm.precision, recall: cm.recall, f1: cm.f1 }
  })
  return {
    model_name: meta.model_name, threshold: thr, default_threshold: meta.default_threshold, metrics: m, threshold_curve: curve,
    train_sessions: meta.split.train, validation_sessions: meta.split.validation, test_sessions: meta.split.test,
    test_purchase_rate: meta.class_balance.test_purchase_rate, model_comparison: meta.model_comparison,
    selection_metric: meta.selection_metric,
    evaluated_on: 'Held-out test split (never used for training, model selection or threshold choice)',
  }
}

async function misclassifiedRows(thr: number) {
  const { test } = await load()
  return test.map(r => fmt(r, thr)).filter(s => s.error_type)
}

// ----------------------------------------------------------------------------- dataset constants
const DATA_DICTIONARY = [
  { feature: 'product_pages', source_column: 'ProductRelated', label: 'Product pages viewed',
    meaning: 'Number of product-related pages the visitor opened during the session.',
    available_when: 'Accumulates during the session; final value known at session end.', available_at_scoring: true,
    leakage_risk: 'Low. Counts browsing before checkout; it does not record whether payment happened.' },
  { feature: 'product_time_sec', source_column: 'ProductRelated_Duration', label: 'Time on product pages',
    meaning: 'Total seconds spent on product-related pages in the session.',
    available_when: 'Accumulates during the session; final value known at session end.', available_at_scoring: true,
    leakage_risk: 'Low. Measures browsing time on product pages only, not checkout pages.' },
  { feature: 'visitor_type', source_column: 'VisitorType', label: 'Visitor type',
    meaning: 'Whether the visitor is new, returning, or other (unclassified) according to analytics cookies.',
    available_when: 'Known at the start of the session.', available_at_scoring: true, leakage_risk: 'None. Determined before any purchase decision.' },
  { feature: 'purchased (target)', source_column: 'Revenue', label: 'Purchase outcome',
    meaning: 'Whether the session ended with a transaction. This is what the model predicts.',
    available_when: 'Only after the session ends with or without a transaction.', available_at_scoring: false,
    leakage_risk: 'This IS the outcome - never used as an input.' },
]
const ALIASES: Record<string, string[]> = {
  product_pages: ['product_pages', 'productrelated', 'product pages', 'pages', 'product_pages_viewed'],
  product_time_sec: ['product_time_sec', 'productrelated_duration', 'product_duration', 'time_on_product_pages', 'duration', 'product time'],
  visitor_type: ['visitor_type', 'visitortype', 'visitor type', 'visitor'],
  purchased: ['purchased', 'revenue', 'purchase', 'converted', 'outcome'],
}
const VISITOR_NORMALISE: Record<string, VisitorType> = {
  new_visitor: 'New_Visitor', 'new visitor': 'New_Visitor', new: 'New_Visitor', returning_visitor: 'Returning_Visitor',
  'returning visitor': 'Returning_Visitor', returning: 'Returning_Visitor', other: 'Other',
}

function parseCsv(text: string): { columns: string[]; rows: Record<string, string | null>[] } {
  const out: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(v => v !== '')) out.push(row)
      row = []
    } else cell += c
  }
  row.push(cell); if (row.some(v => v !== '')) out.push(row)
  if (!out.length) throw new ApiError(400, 'The file is empty.', null)
  const columns = out[0].map(c => c.trim())
  const rows = out.slice(1).map(r => Object.fromEntries(columns.map((c, i) => [c, r[i] === undefined || r[i].trim() === '' ? null : r[i].trim()])))
  if (!rows.length) throw new ApiError(400, 'The CSV has no data rows.', null)
  if (rows.length > 50000) throw new ApiError(413, `Too many rows (${rows.length.toLocaleString()}). Maximum is 50,000.`, null)
  return { columns, rows }
}

async function readCsv(file: File) {
  if (!file.name.toLowerCase().endsWith('.csv')) throw new ApiError(415, 'Please upload a .csv file.', null)
  if (file.size === 0) throw new ApiError(400, 'The file is empty.', null)
  if (file.size > 5 * 1024 * 1024) throw new ApiError(413, 'File is larger than 5 MB.', null)
  return parseCsv(await file.text())
}

function suggestMapping(cols: string[]) {
  const norm = new Map(cols.map(c => [c.trim().toLowerCase(), c]))
  return Object.fromEntries(Object.entries(ALIASES).map(([k, a]) => [k, a.map(x => norm.get(x)).find(Boolean) ?? null])) as Record<string, string | null>
}

type CleanRow = { product_pages: number; product_time_sec: number; visitor_type: VisitorType; purchased?: number | null }
function validateUpload(columns: string[], rows: Record<string, string | null>[], mp: Record<string, string | null>): { report: UploadReport; clean: CleanRow[] } {
  const errors: string[] = [], warnings: string[] = []
  for (const req of ['product_pages', 'product_time_sec', 'visitor_type']) {
    const c = mp[req]
    if (!c) errors.push(`No column mapped to required field '${req}'.`)
    else if (!columns.includes(c)) errors.push(`Mapped column '${c}' for '${req}' is not in the file.`)
  }
  if (errors.length) return { report: { status: 'invalid', errors, warnings }, clean: [] }
  const missing = { product_pages: 0, product_time_sec: 0, visitor_type: 0 }, invalid = { product_pages: 0, product_time_sec: 0, visitor_type: 0 }
  const clean: CleanRow[] = []
  const hasOutcome = !!(mp.purchased && columns.includes(mp.purchased))
  for (const r of rows) {
    const rp = r[mp.product_pages!], rt = r[mp.product_time_sec!], rv = r[mp.visitor_type!]
    const pages = rp === null ? NaN : Number(rp), time = rt === null ? NaN : Number(rt)
    const visitor = rv === null ? undefined : VISITOR_NORMALISE[rv.toLowerCase()]
    if (rp === null) missing.product_pages++; else if (!Number.isFinite(pages) || pages < 0 || pages > LIMITS.pages) invalid.product_pages++
    if (rt === null) missing.product_time_sec++; else if (!Number.isFinite(time) || time < 0 || time > LIMITS.time) invalid.product_time_sec++
    if (rv === null) missing.visitor_type++; else if (!visitor) invalid.visitor_type++
    if (Number.isFinite(pages) && pages >= 0 && pages <= LIMITS.pages && Number.isFinite(time) && time >= 0 && time <= LIMITS.time && visitor) {
      const out: CleanRow = { product_pages: pages, product_time_sec: time, visitor_type: visitor }
      if (hasOutcome) { const o = (r[mp.purchased!] ?? '').toLowerCase(); out.purchased = ['true', '1', 'yes'].includes(o) ? 1 : ['false', '0', 'no'].includes(o) ? 0 : null }
      clean.push(out)
    }
  }
  for (const [c, k] of Object.entries(missing)) if (k) warnings.push(`${k} row(s) have a missing '${c}' value.`)
  for (const [c, k] of Object.entries(invalid)) if (k) warnings.push(`${k} row(s) have an invalid '${c}' value (${c === 'visitor_type' ? 'expected New_Visitor / Returning_Visitor / Other' : 'not a number or out of range'}).`)
  if (!clean.length) errors.push('No rows passed validation.')
  return {
    report: { status: errors.length ? 'invalid' : warnings.length ? 'valid_with_warnings' : 'valid', errors, warnings, rows: rows.length,
      valid_rows: clean.length, skipped_rows: rows.length - clean.length, missing, invalid, has_outcome: hasOutcome },
    clean,
  }
}

interface StoredUpload { id: number; created_at: string; filename: string; rows: number; status: string; report: UploadReport; data: CleanRow[] }

async function uploadScored(id: number) {
  const u = store.get<StoredUpload[]>('uploads', []).find(x => x.id === id)
  if (!u) throw new ApiError(404, 'Upload not found', null)
  const { model } = await load(), thr = await threshold()
  const items = u.data.map(r => {
    const probability = Math.round(model.predict(r) * 1e4) / 1e4
    return { ...r, probability, predicted_purchase: probability >= thr ? 1 : 0 }
  })
  return { u, items, thr }
}

// ----------------------------------------------------------------------------- API
export const localApi = {
  async health() { const { model } = await load(); return { status: 'ok', model_name: model.name } },

  async modelInfo(): Promise<ModelInfo> {
    const { meta } = await load()
    return { ...meta, active_threshold: await threshold() }
  },

  async metrics(thr?: number) { return metricsPayload(thr ?? (await threshold())) },

  async misclassified(p: { error_type?: ErrorType; visitor_type?: string; search?: string; sort?: string; order?: string; limit?: number; offset?: number }) {
    const thr = await threshold()
    let t = await misclassifiedRows(thr)
    const counts = { false_positive: t.filter(s => s.error_type === 'false_positive').length, false_negative: t.filter(s => s.error_type === 'false_negative').length }
    if (p.error_type) t = t.filter(s => s.error_type === p.error_type)
    if (p.visitor_type) t = t.filter(s => s.visitor_type === p.visitor_type)
    if (p.search) t = t.filter(s => s.session_id.toLowerCase().includes(p.search!.trim().toLowerCase()))
    t = sortRows(t, p.sort ?? 'probability', p.order ?? 'desc')
    const off = p.offset ?? 0
    return { threshold: thr, total: t.length, counts, items: t.slice(off, off + (p.limit ?? 25)) }
  },

  async sessions(p: { split?: string; outcome?: string; visitor_type?: string; search?: string; sort?: string; order?: string; limit?: number; offset?: number }) {
    const { rows } = await load(), thr = await threshold()
    let s = p.split && p.split !== 'all' ? rows.filter(r => r.split === p.split) : rows
    if (p.outcome) s = s.filter(r => r.purchased === (p.outcome === 'purchase' ? 1 : 0))
    if (p.visitor_type) s = s.filter(r => r.visitor_type === p.visitor_type)
    if (p.search) s = s.filter(r => r.session_id.toLowerCase().includes(p.search!.trim().toLowerCase()))
    const out = sortRows(s.map(r => fmt(r, thr)), p.sort ?? 'session_id', p.order ?? 'asc')
    const off = p.offset ?? 0
    return { total: out.length, threshold: thr, items: out.slice(off, off + (p.limit ?? 25)) }
  },

  async samples() {
    const { test } = await load(), thr = await threshold()
    const pages = test.map(r => r.product_pages).sort((a, b) => a - b)
    const hi = quantile(pages, 0.9), lo = quantile(pages, 0.25)
    const rules: [string, string, (r: Row) => boolean][] = [
      ['High engagement - purchased', 'high_engagement', r => r.product_pages >= hi && r.purchased === 1],
      ['High engagement - no purchase', 'high_engagement', r => r.product_pages >= hi && r.purchased === 0],
      ['Low engagement - no purchase', 'low_engagement', r => r.product_pages <= lo && r.purchased === 0],
      ['Low engagement - purchased', 'low_engagement', r => r.product_pages <= lo && r.purchased === 1],
      ['New visitor - purchased', 'new_visitor', r => r.visitor_type === 'New_Visitor' && r.purchased === 1],
      ['New visitor - no purchase', 'new_visitor', r => r.visitor_type === 'New_Visitor' && r.purchased === 0],
      ['Returning visitor - purchased', 'returning_visitor', r => r.visitor_type === 'Returning_Visitor' && r.purchased === 1],
      ['Returning visitor - no purchase', 'returning_visitor', r => r.visitor_type === 'Returning_Visitor' && r.purchased === 0],
      ['Typical session - purchased', 'purchase', r => r.product_pages >= 15 && r.product_pages <= 50 && r.purchased === 1],
      ['Typical session - no purchase', 'no_purchase', r => r.product_pages >= 15 && r.product_pages <= 50 && r.purchased === 0],
    ]
    const items: Sample[] = []
    rules.forEach(([title, category, ok], i) => {
      const pool = test.filter(ok)
      if (pool.length) items.push({ title, category, ...fmt(pool[(i * 7919 + 13) % pool.length], thr) })
    })
    return { threshold: thr, items }
  },

  async session(id: string): Promise<SessionDetail> {
    const { rows, model } = await load(), thr = await threshold()
    const r = rows.find(x => x.session_id === id.trim().toUpperCase())
    if (!r) throw new ApiError(404, `Session '${id}' not found. IDs look like S00042.`, null)
    return {
      ...fmt(r, thr), context: r.ctx, explanation: model.explain(r),
      note: r.split === 'test' ? 'Held-out test session: the prediction is a genuine out-of-sample estimate.'
        : `This session was in the ${r.split} split; its score is not an independent evaluation.`,
    }
  },

  async predict(input: SessionInput & { save_to_history?: boolean; source?: string; session_id?: string | null; note?: string }): Promise<Prediction> {
    const x: SessionInput = { product_pages: Number(input.product_pages), product_time_sec: Number(input.product_time_sec), visitor_type: input.visitor_type }
    validateInput(x)
    const { model, meta, test } = await load(), thr = await threshold()
    const prob = model.predict(x), pred = (prob >= thr ? 1 : 0) as 0 | 1
    let history_id: number | null = null
    if (input.save_to_history !== false) {
      const h = store.get<HistoryItem[]>('history', [])
      history_id = (h[0]?.id ?? 0) + 1
      store.set('history', [{ id: history_id, created_at: now(), source: input.source ?? 'custom', session_id: input.session_id ?? null, ...x,
        probability: prob, threshold: thr, predicted: pred, note: input.note ?? null }, ...h].slice(0, 1000))
    }
    const flagged = test.filter(r => r.probability >= thr)
    const precision = flagged.length ? flagged.filter(r => r.purchased).length / flagged.length : 0
    return {
      input: x, probability: Math.round(prob * 1e4) / 1e4, threshold: thr, predicted_class: pred,
      label: pred ? 'Predicted purchase' : 'Predicted no purchase', likelihood_band: band(prob), explanation: model.explain(x),
      base_rate: meta.class_balance.train_purchase_rate, history_id, model_name: model.name,
      caveat: `This is a model estimate from three browsing signals, not a certainty. At this threshold the model is right about ${Math.round(precision * 100)}% of the time when it predicts a purchase (held-out test data).`,
    }
  },

  async history() { return { items: store.get<HistoryItem[]>('history', []) } },
  async clearHistory() { store.set('history', []); notify('history', 'Prediction history cleared'); return { status: 'cleared' } },
  async deleteHistory(id: number) {
    const h = store.get<HistoryItem[]>('history', [])
    if (!h.some(x => x.id === id)) throw new ApiError(404, 'History item not found', null)
    store.set('history', h.filter(x => x.id !== id)); return { status: 'deleted' }
  },

  async settings() { const { meta } = await load(); return { threshold: await threshold(), default_threshold: meta.default_threshold as number } },
  async saveSettings(t: number) {
    if (!(t > 0 && t < 1)) throw new ApiError(422, 'threshold: must be between 0 and 1', null)
    store.set('threshold', t); notify('settings', 'Decision threshold changed', `Now ${Math.round(t * 100)}%`)
    return localApi.settings()
  },
  async resetSettings() { try { localStorage.removeItem('nexora-threshold') } catch { /* no storage */ } return localApi.settings() },

  async notifications() {
    let items = store.get<any[]>('notifications', [])
    if (!items.length) {
      const { meta } = await load()
      notify('model', 'Model loaded', `${meta.model_name} trained on ${meta.split.train.toLocaleString()} sessions is ready (running in your browser).`)
      items = store.get<any[]>('notifications', [])
    }
    return { items, unread: items.filter(i => !i.read).length }
  },
  async readNotifications() { store.set('notifications', store.get<any[]>('notifications', []).map(n => ({ ...n, read: 1 }))); return { status: 'ok' } },

  async dashboard(months?: string[]): Promise<Dashboard> {
    const { rows, meta } = await load()
    const bad = (months ?? []).filter(m => !MONTHS.includes(m))
    if (bad.length) throw new ApiError(422, `Unknown month(s): ${bad.join(', ')}`, null)
    const s = months?.length ? rows.filter(r => months.includes(r.month)) : rows
    if (!s.length) throw new ApiError(404, 'No sessions match this filter', null)
    const n = s.length, buys = s.filter(r => r.purchased).length
    const rate = (g: Row[]) => (g.length ? g.filter(r => r.purchased).length / g.length : 0)
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
    const times = s.map(r => r.product_time_sec).sort((a, b) => a - b)
    const pageEdges = [0, 1, 6, 11, 21, 41, 81, 161, Infinity], pageLabels = ['0', '1-5', '6-10', '11-20', '21-40', '41-80', '81-160', '161+']
    const timeEdges = [0, 60, 300, 600, 1200, 2400, 4800, Infinity], timeLabels = ['<1 min', '1-5 min', '5-10 min', '10-20 min', '20-40 min', '40-80 min', '80+ min']
    const bucket = (v: number, e: number[]) => e.findIndex((x, i) => v >= x && v < e[i + 1])
    return {
      filter: { months: months?.length ? months : MONTHS, available_months: MONTHS },
      kpis: { total_sessions: n, purchase_sessions: buys, non_purchase_sessions: n - buys, conversion_rate: buys / n,
        avg_product_pages: mean(s.map(r => r.product_pages)), avg_product_minutes: mean(times) / 60, median_product_minutes: quantile(times, 0.5) / 60 },
      distribution: [{ name: 'Purchase', value: buys }, { name: 'No purchase', value: n - buys }],
      by_month: MONTHS.map(m => s.filter(r => r.month === m)).filter(g => g.length)
        .map(g => ({ month: g[0].month, sessions: g.length, purchases: g.filter(r => r.purchased).length, conversion_rate: rate(g) })),
      visitors: VISITORS.map(v => s.filter(r => r.visitor_type === v)).filter(g => g.length).map(g => ({
        visitor_type: VISITOR_LABELS[g[0].visitor_type], sessions: g.length, purchases: g.filter(r => r.purchased).length, conversion_rate: rate(g),
        avg_pages: mean(g.map(r => r.product_pages)), avg_minutes: mean(g.map(r => r.product_time_sec)) / 60 })),
      engagement: pageLabels.map((b, i) => { const g = s.filter(r => bucket(r.product_pages, pageEdges) === i); return { bucket: b, sessions: g.length, purchases: g.filter(r => r.purchased).length, conversion_rate: rate(g) } }),
      time_distribution: timeLabels.map((b, i) => { const g = s.filter(r => bucket(r.product_time_sec, timeEdges) === i); return { bucket: b, sessions: g.length, conversion_rate: rate(g) } }),
      feature_importance: meta.permutation_importance.map((i: any) => ({ ...i, label: FEATURE_LABELS[i.feature] })),
      note: 'Dataset covers one year of sessions; only the month is recorded.',
    }
  },

  async dictionary() {
    const { meta } = await load()
    return { features: DATA_DICTIONARY, excluded: meta.excluded_features as Record<string, string>, scoring_point: meta.scoring_point as string,
      source: meta.dataset as string, source_url: 'https://archive.ics.uci.edu/dataset/468/online+shoppers+purchasing+intention+dataset' }
  },

  async datasetSummary() {
    const { rows, meta } = await load(), thr = await threshold()
    const desc = (k: 'product_pages' | 'product_time_sec') => {
      const v = rows.map(r => r[k]).sort((a, b) => a - b)
      return { min: v[0], '25%': quantile(v, 0.25), '50%': quantile(v, 0.5), '75%': quantile(v, 0.75), max: v[v.length - 1], mean: v.reduce((a, b) => a + b, 0) / v.length }
    }
    const count = <T extends string>(f: (r: Row) => T) => rows.reduce((a, r) => { a[f(r)] = (a[f(r)] ?? 0) + 1; return a }, {} as Record<string, number>)
    return { source: meta.dataset as string, rows: rows.length, purchase_rate: rows.filter(r => r.purchased).length / rows.length, missing_values: 0,
      visitor_counts: count(r => r.visitor_type), split_counts: count(r => r.split),
      numeric_summary: { product_pages: desc('product_pages'), product_time_sec: desc('product_time_sec') }, preview: rows.slice(0, 10).map(r => fmt(r, thr)) }
  },

  async inspectUpload(file: File) {
    const { columns, rows } = await readCsv(file)
    const mapping = suggestMapping(columns)
    return { filename: file.name, columns, rows: rows.length, suggested_mapping: mapping, report: validateUpload(columns, rows, mapping).report, preview: rows.slice(0, 8) }
  },

  async upload(file: File, mapping: Record<string, string | null>) {
    const { columns, rows } = await readCsv(file)
    const mp = { ...suggestMapping(columns), ...Object.fromEntries(Object.entries(mapping).filter(([, v]) => v)) }
    const { report, clean } = validateUpload(columns, rows, mp)
    if (report.status === 'invalid') throw new ApiError(422, 'The file failed validation.', { message: 'The file failed validation.', report })
    const ups = store.get<StoredUpload[]>('uploads', [])
    const id = (ups[0]?.id ?? 0) + 1
    store.set('uploads', [{ id, created_at: now(), filename: file.name, rows: clean.length, status: report.status, report, data: clean }, ...ups])
    notify('upload', 'CSV uploaded', `${file.name}: ${clean.length.toLocaleString()} valid rows`)
    return { id, filename: file.name, report, message: 'Stored as a separate analysis dataset in this browser. The model and evaluation data were not changed.' }
  },

  async uploads() { return { items: store.get<StoredUpload[]>('uploads', []).map(({ data: _d, ...u }) => u) } },

  async uploadScored(id: number) {
    const { u, items, thr } = await uploadScored(id)
    const out: { filename: string; rows: number; threshold: number; predicted_purchase_rate: number; label: string; items: Record<string, number | string>[]; uploaded_metrics?: Metrics } = {
      filename: u.filename, rows: items.length, threshold: thr, predicted_purchase_rate: items.filter(i => i.predicted_purchase).length / items.length,
      label: 'Exploratory scores on uploaded data - not part of the model evaluation.', items: items.slice(0, 50) as any,
    }
    const labelled = items.filter(i => i.purchased === 0 || i.purchased === 1)
    if (labelled.length) out.uploaded_metrics = { ...metricsAt(labelled.map(i => i.purchased as number), labelled.map(i => i.probability), thr), average_precision: NaN, roc_auc: NaN }
    return out
  },

  async deleteUpload(id: number) {
    const ups = store.get<StoredUpload[]>('uploads', [])
    if (!ups.some(u => u.id === id)) throw new ApiError(404, 'Upload not found', null)
    store.set('uploads', ups.filter(u => u.id !== id)); return { status: 'deleted' }
  },

  /** Build an export as {filename, headers, rows, title, subtitle} - turned into CSV or PDF by the caller. */
  async report(report: string, uploadId?: number): Promise<{ name: string; title: string; subtitle: string; columns: string[]; rows: (string | number | null)[][] }> {
    const thr = await threshold()
    if (report === 'predictions') {
      const h = store.get<HistoryItem[]>('history', [])
      const cols = ['id', 'created_at', 'source', 'session_id', 'product_pages', 'product_time_sec', 'visitor_type', 'probability', 'threshold', 'predicted', 'note']
      return { name: 'prediction_history', title: 'Prediction history', subtitle: 'Analyst-generated predictions.', columns: cols, rows: h.map(x => cols.map(c => (x as any)[c] ?? null)) }
    }
    if (report === 'misclassified') {
      const t = sortRows(await misclassifiedRows(thr), 'probability', 'desc')
      const cols = ['session_id', 'error_type', 'product_pages', 'product_time_sec', 'visitor_type', 'purchased', 'predicted', 'probability']
      return { name: 'misclassified_sessions', title: 'Misclassified held-out sessions',
        subtitle: `Test split, threshold ${thr.toFixed(2)}. FP = predicted purchase, no purchase happened. FN = purchase happened, model missed it.`,
        columns: cols, rows: t.map(s => [s.session_id, s.error_type, s.product_pages, s.product_time_sec, s.visitor_type, s.actual, s.predicted, s.probability]) }
    }
    if (report === 'metrics') {
      const mp = await metricsPayload(thr), m = mp.metrics, cm = m.confusion_matrix
      const rows: [string, string | number][] = [['Model', mp.model_name], ['Threshold', thr.toFixed(3)], ['Precision (purchase)', m.precision.toFixed(3)],
        ['Recall (purchase)', m.recall.toFixed(3)], ['F1 (purchase)', m.f1.toFixed(3)], ['Accuracy', m.accuracy.toFixed(3)], ['ROC AUC', m.roc_auc.toFixed(3)],
        ['Average precision', m.average_precision.toFixed(3)], ['True positives', cm.tp], ['False positives', cm.fp], ['False negatives', cm.fn], ['True negatives', cm.tn],
        ['Training sessions', mp.train_sessions], ['Validation sessions', mp.validation_sessions], ['Test sessions', mp.test_sessions]]
      return { name: 'model_metrics', title: 'Model performance', subtitle: mp.evaluated_on, columns: ['metric', 'value'], rows }
    }
    if (report === 'upload') {
      if (uploadId === undefined) throw new ApiError(422, 'upload_id is required', null)
      const { u, items } = await uploadScored(uploadId)
      const cols = Object.keys(items[0] ?? {})
      return { name: `upload_${uploadId}_scored`, title: `Uploaded sessions (exploratory scores) - ${u.filename}`, subtitle: '', columns: cols, rows: items.map(i => cols.map(c => (i as any)[c] ?? null)) }
    }
    const d = await localApi.dashboard()
    const rows: [string, string | number][] = [['Total sessions', d.kpis.total_sessions], ['Purchase sessions', d.kpis.purchase_sessions],
      ['Non-purchase sessions', d.kpis.non_purchase_sessions], ['Conversion rate', `${(d.kpis.conversion_rate * 100).toFixed(2)}%`],
      ['Avg product pages', d.kpis.avg_product_pages.toFixed(1)], ['Avg minutes on product pages', d.kpis.avg_product_minutes.toFixed(1)],
      ...d.visitors.map(v => [`Conversion - ${v.visitor_type}`, `${(v.conversion_rate * 100).toFixed(2)}% of ${v.sessions.toLocaleString()}`] as [string, string]),
      ...d.by_month.map(m => [`Conversion - ${m.month}`, `${(m.conversion_rate * 100).toFixed(2)}% of ${m.sessions.toLocaleString()}`] as [string, string])]
    const { meta } = await load()
    return { name: 'dataset_summary', title: 'Dataset summary', subtitle: meta.dataset, columns: ['metric', 'value'], rows }
  },
}

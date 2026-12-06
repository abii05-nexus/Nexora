// Typed client for Nexora. By default everything runs in the browser (engine/localApi.ts:
// the exported, calibrated model + dataset). Build with VITE_BACKEND=server to use the FastAPI backend instead.
import { localApi } from './engine/localApi'
export type VisitorType = 'New_Visitor' | 'Returning_Visitor' | 'Other'
export type ErrorType = 'false_positive' | 'false_negative'

export interface SessionInput { product_pages: number; product_time_sec: number; visitor_type: VisitorType }

export interface Session extends SessionInput {
  session_id: string; split: 'train' | 'validation' | 'test'; actual: 0 | 1; probability: number
  predicted: 0 | 1; error_type: ErrorType | null; month: string; weekend: boolean
}
export interface Sample extends Session { title: string; category: string }

export interface Contribution { feature: string; label: string; value: number | string; contribution: number; direction: 'raises' | 'lowers' }
export interface Explanation { method: string; baseline: number; contributions: Contribution[]; summary: string }

export interface SessionDetail extends Session { context: Record<string, number>; explanation: Explanation; note: string }

export interface Prediction {
  input: SessionInput; probability: number; threshold: number; predicted_class: 0 | 1; label: string
  likelihood_band: string; explanation: Explanation; base_rate: number; history_id: number | null
  model_name: string; caveat: string
}

export interface ConfusionMatrix { tn: number; fp: number; fn: number; tp: number }
export interface Metrics {
  threshold: number; precision: number; recall: number; f1: number; accuracy: number
  confusion_matrix: ConfusionMatrix; average_precision: number; roc_auc: number
}
export interface MetricsPayload {
  model_name: string; threshold: number; default_threshold: number; metrics: Metrics
  threshold_curve: { threshold: number; precision: number; recall: number; f1: number }[]
  train_sessions: number; validation_sessions: number; test_sessions: number; test_purchase_rate: number
  model_comparison: Record<string, number | string>[]; selection_metric: string; evaluated_on: string
}

export interface ModelInfo {
  model_name: string; trained_at: string; random_seed: number; dataset: string; features: string[]
  excluded_features: Record<string, string>; scoring_point: string
  split: { train: number; validation: number; test: number; method: string }
  class_balance: { train_purchase_rate: number; test_purchase_rate: number }
  imbalance_handling: string; default_threshold: number; threshold_method: string; selection_metric: string
  calibration: { method: string; fitted_on: string; test_mean_probability: number; test_purchase_rate: number
    reliability: { bin: string; sessions: number; mean_predicted: number; observed_rate: number }[] }
  model_comparison: Record<string, number | string>[]
  permutation_importance: { feature: string; importance: number; std: number }[]
  active_threshold: number
}

export interface HistoryItem {
  id: number; created_at: string; source: string; session_id: string | null; product_pages: number
  product_time_sec: number; visitor_type: VisitorType; probability: number; threshold: number; predicted: 0 | 1; note: string | null
}

export interface Dashboard {
  filter: { months: string[]; available_months: string[] }
  kpis: { total_sessions: number; purchase_sessions: number; non_purchase_sessions: number; conversion_rate: number
    avg_product_pages: number; avg_product_minutes: number; median_product_minutes: number }
  distribution: { name: string; value: number }[]
  by_month: { month: string; sessions: number; purchases: number; conversion_rate: number }[]
  visitors: { visitor_type: string; sessions: number; purchases: number; conversion_rate: number; avg_pages: number; avg_minutes: number }[]
  engagement: { bucket: string; sessions: number; purchases: number; conversion_rate: number }[]
  time_distribution: { bucket: string; sessions: number; conversion_rate: number }[]
  feature_importance: { feature: string; label: string; importance: number; std: number }[]
  note: string
}

export interface UploadReport {
  status: 'valid' | 'valid_with_warnings' | 'invalid'; errors: string[]; warnings: string[]; rows?: number
  valid_rows?: number; skipped_rows?: number; missing?: Record<string, number>; invalid?: Record<string, number>; has_outcome?: boolean
}

export class ApiError extends Error {
  status: number; detail: unknown
  constructor(status: number, message: string, detail: unknown) { super(message); this.status = status; this.detail = detail }
}

function messageFrom(detail: unknown, status: number): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail.map((d: { loc?: string[]; msg?: string }) => {
      const field = d.loc?.[d.loc.length - 1]
      return `${field ? `${String(field).replace(/_/g, ' ')}: ` : ''}${(d.msg ?? '').replace(/^Value error, /, '')}`
    }).join(' · ')
  }
  if (detail && typeof detail === 'object' && 'message' in detail) return String((detail as { message: string }).message)
  return `Request failed (${status})`
}

const API_BASE = (import.meta.env.VITE_API_URL ?? 'https://nexora-y5b0.onrender.com').replace(/\/+$/, '')

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api${path}`, init)
  } catch {
    throw new ApiError(0, `Cannot reach the Nexora API at ${API_BASE}.`, null)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, messageFrom(body?.detail, res.status), body?.detail)
  return body as T
}

const json = (method: string, data: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})

const qs = (p: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams()
  Object.entries(p).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') s.set(k, String(v)) })
  const out = s.toString()
  return out ? `?${out}` : ''
}

const serverApi = {
  health: () => request<{ status: string; model_name: string }>('/health'),
  modelInfo: () => request<ModelInfo>('/model/info'),
  metrics: (threshold?: number) => request<MetricsPayload>(`/model/metrics${qs({ threshold })}`),
  misclassified: (p: { error_type?: ErrorType; visitor_type?: string; search?: string; sort?: string; order?: string; limit?: number; offset?: number }) =>
    request<{ threshold: number; total: number; counts: Record<ErrorType, number>; items: Session[] }>(`/model/misclassified${qs(p)}`),
  sessions: (p: { split?: string; outcome?: string; visitor_type?: string; search?: string; sort?: string; order?: string; limit?: number; offset?: number }) =>
    request<{ total: number; threshold: number; items: Session[] }>(`/sessions${qs(p)}`),
  samples: () => request<{ threshold: number; items: Sample[] }>('/sessions/samples'),
  session: (id: string) => request<SessionDetail>(`/sessions/${encodeURIComponent(id)}`),
  predict: (input: SessionInput & { save_to_history?: boolean; source?: string; session_id?: string | null; note?: string }) =>
    request<Prediction>('/predict', json('POST', input)),
  history: () => request<{ items: HistoryItem[] }>('/history'),
  clearHistory: () => request('/history', { method: 'DELETE' }),
  deleteHistory: (id: number) => request(`/history/${id}`, { method: 'DELETE' }),
  settings: () => request<{ threshold: number; default_threshold: number }>('/settings'),
  saveSettings: (threshold: number) => request<{ threshold: number; default_threshold: number }>('/settings', json('PUT', { threshold })),
  resetSettings: () => request<{ threshold: number; default_threshold: number }>('/settings/reset', { method: 'POST' }),
  notifications: () => request<{ unread: number; items: { id: number; created_at: string; kind: string; title: string; body: string; read: number }[] }>('/notifications'),
  readNotifications: () => request('/notifications/read', { method: 'POST' }),
  dashboard: (months?: string[]) => request<Dashboard>(`/dashboard/summary${qs({ months: months?.join(',') })}`),
  dictionary: () => request<{ features: { feature: string; source_column: string; label: string; meaning: string; available_when: string; available_at_scoring: boolean; leakage_risk: string }[]
    excluded: Record<string, string>; scoring_point: string; source: string; source_url: string }>('/dataset/dictionary'),
  datasetSummary: () => request<{ source: string; rows: number; purchase_rate: number; missing_values: number; visitor_counts: Record<string, number>
    split_counts: Record<string, number>; numeric_summary: Record<string, Record<string, number>>; preview: Session[] }>('/dataset/summary'),
  inspectUpload: (file: File) => {
    const f = new FormData(); f.append('file', file)
    return request<{ filename: string; columns: string[]; rows: number; suggested_mapping: Record<string, string | null>; report: UploadReport; preview: Record<string, unknown>[] }>('/dataset/inspect', { method: 'POST', body: f })
  },
  upload: (file: File, mapping: Record<string, string | null>) => {
    const f = new FormData(); f.append('file', file); f.append('mapping', JSON.stringify(mapping))
    return request<{ id: number; filename: string; report: UploadReport; message: string }>('/dataset/upload', { method: 'POST', body: f })
  },
  uploads: () => request<{ items: { id: number; created_at: string; filename: string; rows: number; status: string; report: UploadReport }[] }>('/dataset/uploads'),
  uploadScored: (id: number) => request<{ filename: string; rows: number; threshold: number; predicted_purchase_rate: number; label: string
    items: Record<string, number | string>[]; uploaded_metrics?: Metrics }>(`/dataset/uploads/${id}/scored`),
  deleteUpload: (id: number) => request(`/dataset/uploads/${id}`, { method: 'DELETE' }),
}

export type ReportName = 'predictions' | 'misclassified' | 'metrics' | 'dataset-summary' | 'upload'

export const STANDALONE = import.meta.env.VITE_BACKEND !== 'server'
export const api: typeof serverApi = STANDALONE ? (localApi as unknown as typeof serverApi) : serverApi

const exportUrl = (report: ReportName, fmt: 'csv' | 'pdf', uploadId?: number) =>
  `${API_BASE}/api/export/${report}.${fmt}${uploadId ? `?upload_id=${uploadId}` : ''}`

/** Save a generated file. Inside a hosted Claude link the page uses the platform's `downloads`
 *  capability (the viewer confirms); elsewhere a normal browser download. */
async function save(blob: Blob, name: string) {
  const host = (window as unknown as { claude?: { use: (n: string) => Promise<any> } }).claude
  if (host?.use) {
    const dl = await host.use('downloads')
    if (!dl) throw new Error('Downloads are not available in this view. Open the app in a browser to export.')
    try { await dl.save({ filename: name, data: blob }); return }
    catch (e: any) {
      if (e?.code === 'declined') return
      throw new Error(e?.message || 'The download could not be saved.')
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Download a report as CSV or PDF (server-generated, or built in the browser in standalone mode). */
export async function downloadReport(report: ReportName, fmt: 'csv' | 'pdf', uploadId?: number) {
  if (!STANDALONE) {
    const a = document.createElement('a'); a.href = exportUrl(report, fmt, uploadId); a.download = ''
    document.body.appendChild(a); a.click(); a.remove(); return
  }
  const r = await localApi.report(report, uploadId)
  if (fmt === 'csv') {
    const esc = (v: unknown) => { const t = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
    const text = [r.columns, ...r.rows].map(row => row.map(esc).join(',')).join('\n') + '\n'
    await save(new Blob([text], { type: 'text/csv' }), `${r.name}.csv`); return
  }
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  doc.setFontSize(18); doc.text(`Nexora - ${r.title}`, 32, 40)
  doc.setFontSize(9); doc.setTextColor(100); doc.text(`Generated ${new Date().toLocaleString()}. ${r.subtitle}`, 32, 58, { maxWidth: 770 })
  autoTable(doc, { head: [r.columns], body: r.rows.slice(0, 500).map(row => row.map(v => (v === null ? '' : String(v)))), startY: 76,
    styles: { fontSize: 7.5 }, headStyles: { fillColor: [91, 79, 240] }, alternateRowStyles: { fillColor: [244, 245, 251] } })
  if (r.rows.length > 500) doc.text(`Showing first 500 of ${r.rows.length} rows. Use CSV export for all rows.`, 32, (doc as any).lastAutoTable.finalY + 16)
  if (!r.rows.length) doc.text('No rows to report.', 32, 90)
  await save(doc.output('blob'), `${r.name}.pdf`)
}

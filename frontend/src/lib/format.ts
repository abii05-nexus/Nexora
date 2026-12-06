import type { VisitorType } from './api'

export const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`
export const num = (v: number, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d })
export const visitorLabel = (v: VisitorType | string) =>
  ({ New_Visitor: 'New visitor', Returning_Visitor: 'Returning visitor', Other: 'Other' } as Record<string, string>)[v] ?? v

export function duration(sec: number) {
  if (sec < 60) return `${Math.round(sec)}s`
  const m = Math.floor(sec / 60), s = Math.round(sec % 60)
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

export const dateTime = (iso: string) =>
  new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export const GLOSSARY: Record<string, string> = {
  precision: 'Of all the sessions the model flagged as purchases, the share that really did purchase. High precision = few false alarms.',
  recall: 'Of all the sessions that really purchased, the share the model caught. High recall = few missed buyers.',
  f1: 'A single score that balances precision and recall (their harmonic mean). Useful when both matter.',
  accuracy: 'Share of all sessions classified correctly. Can look good even for a weak model when most sessions do not purchase.',
  false_positive: 'The model predicted a purchase, but no purchase happened (a false alarm).',
  false_negative: 'A purchase happened, but the model predicted no purchase (a missed buyer).',
  threshold: 'The cut-off: sessions scoring at or above it are labelled "predicted purchase". Lower = catch more buyers but more false alarms.',
  probability: 'The model’s estimated chance of purchase. Probabilities are calibrated: among sessions scored ~30%, about 30% purchased in held-out data. It is an estimate, not a certainty.',
  base_rate: 'The overall share of sessions that purchase (about 15.5% in this dataset). A useful yardstick for any score.',
  shap: 'Shapley values split the difference between this session’s score and an average session’s score among the three inputs. They describe the model, not cause and effect.',
  test_set: 'Sessions held back during development. The model never saw them while training, choosing a model or picking the threshold, so results on them are a fair check.',
  confusion_matrix: 'A 2×2 table counting correct and incorrect predictions for each actual outcome.',
  roc_auc: 'How well the scores rank buyers above non-buyers (0.5 = random, 1.0 = perfect).',
}

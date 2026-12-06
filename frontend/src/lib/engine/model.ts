// In-browser copy of the trained, calibrated Random Forest (exported by backend/app/ml/export_web.py).
// Reproduces scikit-learn: log1p + one-hot preprocessing, float32 split comparisons,
// averaged leaf probabilities, then Platt (sigmoid) calibration.
import type { Explanation, SessionInput, VisitorType } from '../api'

interface Tree { f: number[]; t: number[]; l: number[]; r: number[]; p: number[] }
export interface ModelJson {
  name: string; visitor_types: VisitorType[]; sigmoid: { a: number; b: number }; trees: Tree[]
  background: { product_pages: number[]; product_time_sec: number[]; visitor_type: VisitorType[] }
}

const FEATURES = ['product_pages', 'product_time_sec', 'visitor_type'] as const
type Feature = typeof FEATURES[number]
const LABELS: Record<Feature, string> = { product_pages: 'Product pages viewed', product_time_sec: 'Time on product pages', visitor_type: 'Visitor type' }

export class ForestModel {
  private m: ModelJson
  constructor(m: ModelJson) { this.m = m }
  get name() { return this.m.name }

  /** Encoded row as float32, like sklearn's tree input. */
  private encode(x: SessionInput): number[] {
    const v = this.m.visitor_types
    return [Math.log1p(x.product_pages), Math.log1p(x.product_time_sec), ...v.map(t => (t === x.visitor_type ? 1 : 0))].map(Math.fround)
  }

  private raw(row: number[]): number {
    let sum = 0
    for (const tr of this.m.trees) {
      let n = 0
      while (tr.l[n] !== -1) n = row[tr.f[n]] <= tr.t[n] ? tr.l[n] : tr.r[n]
      sum += tr.p[n]
    }
    return sum / this.m.trees.length
  }

  predict(x: SessionInput): number {
    const { a, b } = this.m.sigmoid
    return 1 / (1 + Math.exp(a * this.raw(this.encode(x)) + b))
  }

  /** Exact interventional Shapley values over all 2^3 coalitions against the training background. */
  explain(x: SessionInput): Explanation {
    const bg = this.m.background, n = bg.product_pages.length
    const cache = new Map<number, number>()
    const value = (mask: number) => {
      if (!cache.has(mask)) {
        let s = 0
        for (let i = 0; i < n; i++) {
          s += this.predict({
            product_pages: mask & 1 ? x.product_pages : bg.product_pages[i],
            product_time_sec: mask & 2 ? x.product_time_sec : bg.product_time_sec[i],
            visitor_type: mask & 4 ? x.visitor_type : bg.visitor_type[i],
          })
        }
        cache.set(mask, s / n)
      }
      return cache.get(mask)!
    }
    const fact = [1, 1, 2, 6]
    const contribs = FEATURES.map((f, i) => {
      const bit = 1 << i
      let phi = 0
      for (let s = 0; s < 8; s++) {
        if (s & bit) continue
        const k = [1, 2, 4].filter(b => s & b).length
        phi += (fact[k] * fact[3 - k - 1] / fact[3]) * (value(s | bit) - value(s))
      }
      return { feature: f, label: LABELS[f], value: x[f], contribution: Math.round(phi * 1e4) / 1e4, direction: (phi > 0 ? 'raises' : 'lowers') as 'raises' | 'lowers' }
    }).sort((p, q) => Math.abs(q.contribution) - Math.abs(p.contribution))
    const base = value(0), top = contribs[0]
    return {
      method: `Exact Shapley values (3 features, ${n}-session training background)`,
      baseline: Math.round(base * 1e4) / 1e4, contributions: contribs,
      summary: `Compared with a typical training session (average score ${(base * 100).toFixed(0)}%), ${top.label.toLowerCase()} ${top.direction} this estimate the most (${top.contribution >= 0 ? '+' : ''}${(top.contribution * 100).toFixed(1)}%).`,
    }
  }
}

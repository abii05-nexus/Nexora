// Checks the in-browser model reproduces scikit-learn. Run: npx tsx e2e/parity.test.ts
import fs from 'node:fs'
import { ForestModel } from '../src/lib/engine/model'
const model = new ForestModel(JSON.parse(fs.readFileSync('public/data/model.json', 'utf8')))
const ref = JSON.parse(fs.readFileSync('e2e/parity_reference.json', 'utf8'))
let worst = 0
ref.rows.forEach((r: any, i: number) => { worst = Math.max(worst, Math.abs(model.predict(r) - ref.p[i])) })
const t0 = performance.now(); const e = model.explain(ref.rows[0]); const ms = performance.now() - t0
const additive = Math.abs(e.baseline + e.contributions.reduce((a, c) => a + c.contribution, 0) - model.predict(ref.rows[0]))
console.log(`max |js - sklearn| = ${worst.toExponential(2)} over ${ref.rows.length} rows; explain ${ms.toFixed(0)} ms; additivity gap ${additive.toExponential(1)}`)
if (worst > 1e-6 || additive > 1e-3) { console.error('PARITY FAILED'); process.exit(1) }
console.log('PARITY OK')

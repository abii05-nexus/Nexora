// End-to-end check of the 10 required workflows against a running app.
// Usage: backend on :8000, `npm run dev` on :5173, then `node e2e/workflows.mjs [screenshotDir]`
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const { chromium } = createRequire(import.meta.url)('playwright') // pre-installed globally or as a devDependency
const BASE = process.env.BASE_URL ?? 'http://localhost:5173'
const R = process.env.ROUTER === 'browser' ? '' : '/#' // server mode uses BrowserRouter, standalone uses HashRouter
const shots = process.argv[2]
const results = [] // printed as each step finishes, and summarised at the end

const errors = []

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
const page = await ctx.newPage()
page.setDefaultTimeout(10000)
page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()) })
page.on('pageerror', e => errors.push(String(e)))

async function step(name, fn) {
  try { await fn(); results.push(['PASS', name]) } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]) }
  console.log(...results.at(-1))
  if (shots) await page.screenshot({ path: path.join(shots, `${results.length.toString().padStart(2, '0')}-${name.replace(/\W+/g, '_')}.png`), fullPage: false })
}
const expectText = async (t, timeout = 8000) => page.getByText(t, { exact: false }).first().waitFor({ timeout })

await step('login: create account, sign out, sign in', async () => {
  await page.goto(BASE + R + '/')
  await expectText('Create an account')
  await page.getByRole('button', { name: 'Create account', exact: true }).last().click()
  await expectText('Enter your name'); await expectText('Use at least 8 characters')
  await page.getByLabel('Full name').fill('Test Analyst')
  await page.getByLabel('Email').fill('test@example.com')
  await page.getByLabel('Password', { exact: true }).fill('secret123')
  await page.getByLabel('Confirm password').fill('secret123')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create account', exact: true }).last().click()
  await page.getByLabel('User profile').waitFor()
  await page.getByLabel('User profile').click(); await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Sign out' }).last().click()
  await expectText('Welcome back')
  await page.getByLabel('Email').fill('test@example.com'); await page.getByLabel('Password', { exact: true }).fill('wrongpass1')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expectText('Email or password is incorrect')
  await page.getByLabel('Password', { exact: true }).fill('secret123')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('User profile').waitFor()
})

await step('dashboard loads real KPIs', async () => {
  await page.goto(BASE + R + '/')
  await expectText('12,330'); await expectText('15.5%')
  await page.getByRole('button', { name: /^Nov/ }).click()
  await expectText('2,998')
})

await step('1 select sample session and predict', async () => {
  await page.goto(BASE + R + '/sessions')
  await page.getByRole('button', { name: 'Predict' }).first().click()
  await page.waitForURL('**/predict')
  await expectText('purchase probability'); await expectText('Why this score?'); await expectText('Loaded from session')
})

await step('2 enter custom session and predict', async () => {
  await page.goto(BASE + R + '/predict')
  await page.fill('#pages', '40'); await page.fill('#minutes', '30')
  await page.getByRole('button', { name: /New\s*First visit/ }).click()
  await page.getByRole('button', { name: 'Predict purchase likelihood' }).click()
  await expectText('in 100')
})

await step('3 invalid input shows errors (frontend + backend)', async () => {
  await page.getByRole('button', { name: 'Reset' }).click()
  await page.fill('#pages', '-3'); await page.fill('#minutes', 'abc')
  await page.getByRole('button', { name: 'Predict purchase likelihood' }).click()
  await expectText('Cannot be negative'); await expectText('Use a number of minutes')
  
})

await step('4 inspect false positives', async () => {
  await page.goto(BASE + R + '/misclassified')
  await expectText('Predicted purchase, but no purchase happened')
  await page.locator('tbody tr').first().click()
  await expectText('predicted a purchase, but the visitor left without buying')
  await page.keyboard.press('Escape')
})

await step('5 inspect false negatives', async () => {
  await page.getByRole('button', { name: /False negatives/ }).first().click()
  await page.locator('tbody tr').first().getByText('False negative').waitFor()
  await page.locator('tbody tr').first().click()
  await expectText('the model scored the session below the threshold')
  await page.keyboard.press('Escape')
})

await step('6 view model performance', async () => {
  await page.goto(BASE + R + '/performance')
  await expectText('Precision (purchase)'); await expectText('True positives'); await expectText('Worked examples')
  await expectText('Random Forest')
})

await step('7 what-if simulator', async () => {
  await page.goto(BASE + R + '/predict')
  await page.fill('#pages', '10'); await page.fill('#minutes', '5')
  await page.getByRole('button', { name: /Returning\s*Visited before/ }).click()
  await page.getByRole('button', { name: 'Predict purchase likelihood' }).click()
  await expectText('in 100')
  await page.getByRole('button', { name: 'Explore in what-if simulator' }).click()
  await page.getByRole('button', { name: 'Increase Product pages viewed' }).click()
  await page.getByLabel('Product pages viewed', { exact: true }).fill('80')
  await page.getByRole('tab', { name: 'New' }).click()
  await page.waitForTimeout(2000)
  const diff = await page.getByText('Difference', { exact: true }).locator('..').innerText()
  if (!/pts/.test(diff) || /\+0\.0|−0\.0/.test(diff)) throw new Error('difference did not change: ' + diff)
})

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'))
await step('8 upload valid CSV', async () => {
  const f = path.join(tmp, 'valid.csv')
  fs.writeFileSync(f, 'ProductRelated,ProductRelated_Duration,VisitorType,Revenue\n10,300,Returning_Visitor,FALSE\n55,2400,New_Visitor,TRUE\n,100,Other,FALSE\n')
  await page.goto(BASE + R + '/dataset')
  await page.getByRole('tab', { name: 'Upload CSV' }).click()
  await page.getByTestId('csv-input').setInputFiles(f)
  await expectText('Check the column mapping')
  await page.getByRole('button', { name: 'Validate & upload' }).click()
  await expectText('Exploratory scores')
  await page.keyboard.press('Escape')
})

await step('9 invalid CSV shows clear error', async () => {
  const f = path.join(tmp, 'bad.csv')
  fs.writeFileSync(f, 'foo,bar\n1,2\n')
  await page.getByTestId('csv-input').setInputFiles(f)
  await expectText('No column mapped')
  const btn = page.getByRole('button', { name: 'Validate & upload' })
  if (!(await btn.isDisabled())) throw new Error('upload not blocked')
  const txt = path.join(tmp, 'x.txt'); fs.writeFileSync(txt, 'hi')
  await page.getByTestId('csv-input').setInputFiles(txt)
  await expectText('Please choose a .csv file')
})

await step('10 export prediction results', async () => {
  await page.goto(BASE + R + '/predict?tab=history')
  await expectText('Prediction history')
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).first().click()])
  const p = await dl.path(); const body = fs.readFileSync(p, 'utf8')
  if (!body.startsWith('id,created_at') || body.trim().split('\n').length < 2) throw new Error('bad export')
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PDF' }).first().click()])
  if (fs.readFileSync(await pdf.path()).subarray(0, 4).toString() !== '%PDF') throw new Error('bad pdf')
})

await step('compare sessions + search + settings', async () => {
  await page.goto(BASE + R + '/sessions?tab=compare')
  await expectText('Difference (B − A)')
  await page.getByLabel('Search').fill('42'); await page.keyboard.press('Enter')
  await expectText('Session S00042')
  await page.keyboard.press('Escape')
  await page.goto(BASE + R + '/settings'); await expectText('Validated default')
})

await step('mobile layout', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(BASE + R + '/predict')
  await page.getByLabel('Open menu').click(); await page.getByText('Workspace').last().waitFor()
  await page.setViewportSize({ width: 1440, height: 1000 })
})

await browser.close()
console.log(errors.length ? `Console errors:\n${[...new Set(errors)].join('\n')}` : 'No console errors')
process.exit(results.some(r => r[0] === 'FAIL') || errors.length ? 1 : 0)

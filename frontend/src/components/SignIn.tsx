import { ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck, UserRound } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { getProfile, saveProfile } from '../lib/profile'
import { cx } from './ui'

/*
 * Nexora has no server-side accounts. Accounts made here live only in this browser:
 * the password is stored as a salted SHA-256 hash in localStorage, never as plain text.
 * This keeps a shared computer tidy; it is not a substitute for real authentication.
 */
type Account = { name: string; role: string; salt: string; hash: string }
const KEY = 'nexora-accounts'
const load = (): Record<string, Account> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
const store = (a: Record<string, Account>) => localStorage.setItem(KEY, JSON.stringify(a))
async function hashPw(pw: string, salt: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pw))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

type Mode = 'signin' | 'signup' | 'forgot'

export default function SignIn() {
  const [mode, setMode] = useState<Mode>(() => Object.keys(load()).length ? 'signin' : 'signup')
  const [email, setEmail] = useState(getProfile().email || '')
  const [name, setName] = useState('')
  const [role, setRole] = useState('Data analyst')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [agree, setAgree] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const switchMode = (m: Mode) => { setMode(m); setErrors({}); setPw(''); setPw2('') }
  const enter = (p: { name: string; role: string; email: string }) => {
    saveProfile({ ...p, signedIn: true, remember })
    toast.success(`Welcome${p.name ? `, ${p.name.split(' ')[0]}` : ''}`)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const em = email.trim().toLowerCase(), errs: Record<string, string> = {}
    if (!EMAIL.test(em)) errs.email = 'Enter a valid email address'
    const accounts = load()
    if (mode === 'forgot') {
      if (Object.keys(errs).length) return setErrors(errs)
      if (!accounts[em]) return setErrors({ email: 'No account with this email in this browser' })
      delete accounts[em]; store(accounts)
      toast.success('Account removed from this browser. Create it again with a new password.')
      return switchMode('signup')
    }
    if (mode === 'signup') {
      if (!name.trim()) errs.name = 'Enter your name'
      if (pw.length < 8) errs.pw = 'Use at least 8 characters'
      else if (!/\d/.test(pw) || !/[a-zA-Z]/.test(pw)) errs.pw = 'Use letters and at least one number'
      if (pw2 !== pw) errs.pw2 = 'Passwords do not match'
      if (!agree) errs.agree = 'Please accept the terms to continue'
      if (accounts[em]) errs.email = 'An account with this email already exists. Sign in instead.'
    } else if (!pw) errs.pw = 'Enter your password'
    if (Object.keys(errs).length) return setErrors(errs)
    setBusy(true)
    try {
      if (mode === 'signup') {
        const salt = crypto.getRandomValues(new Uint32Array(4)).join('-')
        accounts[em] = { name: name.trim(), role: role.trim() || 'Data analyst', salt, hash: await hashPw(pw, salt) }
        store(accounts)
        enter({ name: name.trim(), role: accounts[em].role, email: em })
      } else {
        const a = accounts[em]
        if (!a || a.hash !== await hashPw(pw, a.salt)) return setErrors({ pw: 'Email or password is incorrect' })
        enter({ name: a.name, role: a.role, email: em })
      }
    } finally { setBusy(false) }
  }

  const title = { signin: 'Welcome back', signup: 'Create an account', forgot: 'Reset your password' }[mode]
  const sub = {
    signin: 'Sign in to explore sessions and purchase predictions',
    signup: 'Set up your analyst workspace in a few seconds',
    forgot: 'Accounts live only in this browser, so the password cannot be emailed. Remove the account here, then create it again.',
  }[mode]

  return (
    <div className="relative grid min-h-screen bg-[#0b0c10] text-white lg:grid-cols-2">
      {/* Full-page analytics photo, darkened so all text stays readable. */}
      <img src={`${import.meta.env.BASE_URL}login-bg.webp`} alt="" className="fixed inset-0 size-full object-cover" />
      <div className="fixed inset-0 bg-gradient-to-br from-[#0b0c10]/70 via-[#14123a]/60 to-[#0b0c10]/85" />
      <Showcase />
      <div className="relative flex flex-col border-white/10 bg-[#0b0c10]/75 px-6 py-6 backdrop-blur-2xl sm:px-10 lg:border-l">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 lg:invisible"><img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="size-7" /><b className="font-display font-extrabold">Nex<span className="bg-gradient-to-r from-sky-400 to-indigo-400 bg-clip-text text-transparent">ora</span></b></span>
          {mode !== 'forgot' && (
            <button onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')} className="rounded-full px-4 py-2 text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white">
              {mode === 'signin' ? 'Create account' : 'Login'}
            </button>
          )}
        </div>

        <form onSubmit={submit} noValidate className="page-in m-auto w-full max-w-[380px] space-y-4 py-10" key={mode}>
          <div className="mb-6 text-center">
            <h1 className="font-display text-[28px] font-semibold tracking-tight">{title}</h1>
            <p className="mt-1.5 text-sm text-white/55">{sub}</p>
          </div>

          {mode === 'signup' && <>
            <Field icon={<UserRound />} id="name" label="Full name" err={errors.name}>
              <input id="name" autoComplete="name" placeholder="Alex Morgan" value={name} onChange={e => setName(e.target.value)} />
            </Field>
            <label className="block"><span className="sr-only">Role</span>
              <select aria-label="Role" value={role} onChange={e => setRole(e.target.value)} className="h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-500/20">
                {['Data analyst', 'Marketing analyst', 'Product manager', 'E-commerce manager', 'Data scientist', 'Student'].map(r => <option key={r} className="bg-[#16171d]">{r}</option>)}
              </select>
            </label>
          </>}

          <Field icon={<Mail />} id="email" label="Email" err={errors.email}>
            <input id="email" type="email" autoComplete="email" autoFocus placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} />
          </Field>

          {mode !== 'forgot' && (
            <Field icon={<Lock />} id="pw" label="Password" err={errors.pw}
              after={<button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="p-1 text-white/45 hover:text-white">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>}>
              <input id="pw" type={show ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} />
            </Field>
          )}
          {mode === 'signup' && <>
            <Strength pw={pw} />
            <Field icon={<Lock />} id="pw2" label="Confirm password" err={errors.pw2}>
              <input id="pw2" type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="Confirm password" value={pw2} onChange={e => setPw2(e.target.value)} />
            </Field>
          </>}

          {mode === 'signin' && (
            <div className="flex items-center justify-between text-sm">
              <label className="flex cursor-pointer items-center gap-2 text-white/65"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} className="size-4 accent-brand-500" />Remember me</label>
              <button type="button" onClick={() => switchMode('forgot')} className="text-white/65 underline-offset-4 hover:text-white hover:underline">Forgot password?</button>
            </div>
          )}
          {mode === 'signup' && (
            <div>
              <label className="flex cursor-pointer items-start gap-2 text-sm text-white/65"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-brand-500" />
                <span>I agree to the <a className="text-white underline underline-offset-4" href="#terms" onClick={e => { e.preventDefault(); toast.info('Nexora is a local analysis tool: your data stays in this browser.') }}>Terms of Service</a> and <a className="text-white underline underline-offset-4" href="#privacy" onClick={e => { e.preventDefault(); toast.info('Nothing you enter is sent anywhere. Profile, history and uploads are stored only in this browser.') }}>Privacy Policy</a>.</span></label>
              {errors.agree && <p className="mt-1 text-xs text-rose-400">{errors.agree}</p>}
            </div>
          )}

          <button disabled={busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-60">
            {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Remove account from this browser'}<ArrowRight className="size-4" />
          </button>

          {mode === 'forgot' ? (
            <button type="button" onClick={() => switchMode('signin')} className="w-full text-center text-sm text-white/65 hover:text-white">Back to sign in</button>
          ) : <>
            <div className="flex items-center gap-3 py-1 text-[11px] uppercase tracking-wider text-white/40"><span className="h-px flex-1 bg-white/10" />Or continue with<span className="h-px flex-1 bg-white/10" /></div>
            <button type="button" onClick={() => enter({ name: 'Guest analyst', role: 'Guest', email: '' })}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.03] text-sm font-medium transition hover:bg-white/[0.08]">
              <UserRound className="size-4" />Guest access (demo)
            </button>
            <p className="text-center text-sm text-white/55">
              {mode === 'signin' ? <>New to Nexora? <button type="button" onClick={() => switchMode('signup')} className="font-medium text-white underline-offset-4 hover:underline">Create an account</button></>
                : <>Already have an account? <button type="button" onClick={() => switchMode('signin')} className="font-medium text-white underline-offset-4 hover:underline">Sign in</button></>}
            </p>
          </>}
          <p className="flex items-center justify-center gap-1.5 pt-2 text-center text-[11px] text-white/35"><ShieldCheck className="size-3.5" />Stored only in this browser. Passwords are saved as a salted hash.</p>
        </form>
      </div>
    </div>
  )
}

function Field({ icon, id, label, err, after, children }: { icon: ReactNode; id: string; label: string; err?: string; after?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className={cx('flex h-11 items-center gap-2.5 rounded-xl border bg-white/[0.04] px-3.5 transition focus-within:ring-4 [&_input]:h-full [&_input]:flex-1 [&_input]:bg-transparent [&_input]:text-sm [&_input]:text-white [&_input]:outline-none [&_input]:placeholder:text-white/35 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-white/40',
        err ? 'border-rose-400/70 focus-within:ring-rose-500/20' : 'border-white/12 focus-within:border-brand-400 focus-within:ring-brand-500/20')}>
        {icon}{children}{after}
      </div>
      {err && <p className="mt-1 text-xs text-rose-400" role="alert">{err}</p>}
    </div>
  )
}

function Strength({ pw }: { pw: string }) {
  const score = [pw.length >= 8, /\d/.test(pw) && /[a-zA-Z]/.test(pw), /[A-Z]/.test(pw) && /[a-z]/.test(pw), /[^a-zA-Z0-9]/.test(pw) || pw.length >= 12].filter(Boolean).length
  const label = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][pw ? score : 0]
  const color = ['bg-rose-500', 'bg-rose-500', 'bg-amber-400', 'bg-emerald-400', 'bg-emerald-400'][score]
  if (!pw) return null
  return (
    <div className="-mt-1 flex items-center gap-2" aria-live="polite">
      <div className="flex flex-1 gap-1">{[0, 1, 2, 3].map(i => <span key={i} className={cx('h-1 flex-1 rounded-full', i < score ? color : 'bg-white/10')} />)}</div>
      <span className="w-16 text-right text-[11px] text-white/50">{label}</span>
    </div>
  )
}

/** Left panel: over the page photo with real figures from the dataset in glass cards. */
function Showcase() {
  return (
    <div className="relative hidden overflow-hidden lg:block">
      <div className="absolute -left-24 top-1/3 size-96 rounded-full bg-brand-500/30 blur-3xl" />
      <div className="relative flex h-full flex-col p-10">
        <div className="flex items-center gap-2.5">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="size-9" />
          <div className="leading-tight"><p className="font-display text-xl font-extrabold tracking-tight">Nex<span className="bg-gradient-to-r from-sky-400 to-indigo-400 bg-clip-text text-transparent">ora</span></p><p className="whitespace-nowrap text-[11px] font-medium tracking-wide text-white/70">Analyze<span className="mx-1 text-brand-400">•</span>Discover<span className="mx-1 text-brand-400">•</span>Grow</p></div>
        </div>

        <div className="my-auto">
          <figure className="login-glass overflow-hidden rounded-3xl p-2">
            <img src={`${import.meta.env.BASE_URL}login-hero.webp`} alt="Analyst using a touch screen analytics dashboard" className="aspect-video w-full rounded-[18px] object-cover" />
          </figure>
        </div>

        <blockquote className="max-w-md">
          <p className="text-lg leading-relaxed text-white/90">“See which browsing sessions are likely to end in a purchase, and exactly why the model thinks so.”</p>
          <footer className="mt-3 text-sm text-white/55">Trained on 12,330 real sessions from the UCI Online Shoppers dataset</footer>
        </blockquote>
      </div>
    </div>
  )
}

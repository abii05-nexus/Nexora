import { Bell, BookOpen, ChevronDown, History, LogOut, UserRound, Database, FlaskConical, Gauge, HelpCircle, LayoutDashboard, Menu, Moon, Search, Settings, Sun, Telescope, X } from 'lucide-react'
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { api, STANDALONE } from '../lib/api'
import { dateTime, GLOSSARY, num, pct } from '../lib/format'
import { getProfile, initials, saveProfile, useProfile } from '../lib/profile'
import { useAsync } from '../lib/hooks'
import { useTheme } from '../lib/theme'
import { Badge, Button, ConfirmDialog, cx, Modal } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/sessions', label: 'Session Explorer', icon: Telescope },
  { to: '/predict', label: 'Purchase Prediction', icon: FlaskConical },
  { to: '/performance', label: 'Model Performance', icon: Gauge },
  { to: '/dataset', label: 'Dataset Management', icon: Database },
  { to: '/settings', label: 'Settings', icon: Settings },
]

function Logo() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="size-8" />
      <div className="leading-tight">
        <p className="font-display text-[17px] font-extrabold tracking-tight text-ink">Nex<span className="bg-gradient-to-r from-blue-500 to-indigo-600 bg-clip-text text-transparent">ora</span></p>
        <p className="whitespace-nowrap text-[11px] font-medium tracking-wide text-muted">Analyze<span className="mx-1 text-brand-500">•</span>Discover<span className="mx-1 text-brand-500">•</span>Grow</p>
      </div>
    </div>
  )
}

export default function Layout() {
  const [mobileNav, setMobileNav] = useState(false)
  const [help, setHelp] = useState(false)
  const loc = useLocation()
  useEffect(() => setMobileNav(false), [loc.pathname])
  const health = useAsync(() => api.health(), [])

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-4">
      <div className="mb-5 mt-1"><Logo /></div>
      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">Workspace</p>
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === '/'}
          className={({ isActive }) => cx('group flex items-center gap-3 rounded-full border px-3.5 py-2.5 text-sm font-medium transition-all',
            isActive ? 'border-white/30 bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'border-transparent text-muted hover:border-white/40 hover:bg-white/30 dark:hover:bg-white/10 hover:text-ink')}>
          <Icon className="size-[18px] shrink-0" strokeWidth={1.8} />{label}
        </NavLink>
      ))}
      <div className="mt-3 rounded-2xl border border-line bg-subtle p-4">
        <div className="flex items-center gap-2 text-xs font-medium text-ink">
          <span className={cx('size-2 rounded-full', health.data ? 'bg-emerald-500' : health.error ? 'bg-rose-500' : 'bg-amber-400')} />
          {health.data ? 'Model online' : health.error ? 'API unreachable' : 'Connecting…'}
        </div>
        <p className="mt-1 text-xs text-muted">{health.data ? `${health.data.model_name} · ${STANDALONE ? 'runs in your browser' : 'calibrated'}` : health.error ? (STANDALONE ? 'Could not load the model files.' : 'Start the backend on port 8000.') : ' '}</p>
      </div>
    </nav>
  )

  return (
    <div className="flex h-full gap-3 p-3">
      <aside className="card hidden w-64 shrink-0 overflow-y-auto lg:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30" onClick={() => setMobileNav(false)} />
          <aside className="glass-strong page-in absolute inset-y-0 left-0 w-72 border-r border-line shadow-xl">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <TopBar onMenu={() => setMobileNav(true)} onHelp={() => setHelp(true)} />
        <main className="flex-1 overflow-y-auto rounded-2xl">
          <div key={loc.pathname} className="page-in mx-auto max-w-[1400px] px-2 py-4 sm:px-5 sm:py-6"><Suspense fallback={<PageLoading />}><Outlet /></Suspense></div>
        </main>
      </div>
      <HelpDrawer open={help} onClose={() => setHelp(false)} />
    </div>
  )
}

function TopBar({ onMenu, onHelp }: { onMenu: () => void; onHelp: () => void }) {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [notifOpen, setNotifOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const notifs = useAsync(() => api.notifications(), [])
  const ref = useRef<HTMLDivElement>(null)
  const { pathname, search } = useLocation()
  useEffect(() => { setNotifOpen(false); setProfileOpen(false) }, [pathname, search])
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setNotifOpen(false); setProfileOpen(false) } }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = q.trim()
    if (!v) return
    const page = NAV.find(n => n.label.toLowerCase().includes(v.toLowerCase()))
    if (page) { nav(page.to); setQ(''); return }
    const id = /^\d+$/.test(v) ? `S${v.padStart(5, '0')}` : v.toUpperCase()
    if (!/^S\d{5}$/.test(id)) { toast.error('Search for a session ID (e.g. S00042) or a page name'); return }
    nav(`/sessions?open=${id}`); setQ('')
  }

  const openNotifs = async () => {
    setNotifOpen(o => !o); setProfileOpen(false)
    if (!notifOpen && notifs.data?.unread) { await api.readNotifications().catch(() => null); notifs.reload() }
  }

  return (
    <header className="card relative z-30 flex h-16 shrink-0 items-center gap-3 px-3 sm:px-5">
      <button onClick={onMenu} className="rounded-lg p-2 text-muted hover:bg-subtle-2 lg:hidden" aria-label="Open menu"><Menu className="size-5" /></button>
      <form onSubmit={submit} className="relative max-w-md flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search session ID (S00042) or page…" aria-label="Search"
          className="w-full rounded-xl border border-line bg-subtle/80 py-2 pl-9 pr-3 text-sm outline-none transition focus:border-brand-500 focus:bg-surface focus:ring-4 focus:ring-brand-100" />
      </form>
      <div ref={ref} className="ml-auto flex items-center gap-1">
        <ThemeButton />
        <button onClick={onHelp} className="rounded-xl p-2 text-muted transition-colors hover:bg-subtle-2 hover:text-ink" aria-label="Help and glossary" title="Help & glossary"><HelpCircle className="size-5" /></button>
        <div className="relative">
          <button onClick={openNotifs} className="relative rounded-xl p-2 text-muted transition-colors hover:bg-subtle-2 hover:text-ink" aria-label="Notifications">
            <Bell className="size-5" />
            {!!notifs.data?.unread && <span className="absolute right-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-brand-600 text-[10px] font-semibold text-white">{notifs.data.unread}</span>}
          </button>
          {notifOpen && (
            <div className="card glass-strong page-in absolute right-0 top-12 w-80 overflow-hidden">
              <p className="border-b border-line px-4 py-3 text-sm font-semibold">Notifications</p>
              <div className="max-h-80 overflow-y-auto">
                {notifs.data?.items.length ? notifs.data.items.map(n => (
                  <div key={n.id} className="border-b border-line/70 px-4 py-3 last:border-0">
                    <p className="text-sm font-medium text-ink">{n.title}</p>
                    {n.body && <p className="text-xs text-muted">{n.body}</p>}
                    <p className="mt-1 text-[11px] text-faint">{dateTime(n.created_at)}</p>
                  </div>
                )) : <p className="px-4 py-6 text-center text-sm text-muted">You’re all caught up.</p>}
              </div>
            </div>
          )}
        </div>
        <ProfileMenu open={profileOpen} setOpen={o => { setProfileOpen(o); setNotifOpen(false) }} onHelp={onHelp} />
      </div>
    </header>
  )
}

const TERM_TITLES: Record<string, string> = {
  probability: 'Purchase probability', threshold: 'Decision threshold', base_rate: 'Base rate', precision: 'Precision', recall: 'Recall',
  f1: 'F1 score', accuracy: 'Accuracy', false_positive: 'False positive', false_negative: 'False negative', confusion_matrix: 'Confusion matrix',
  test_set: 'Held-out test set', shap: 'Feature contributions (Shapley values)', roc_auc: 'ROC AUC',
}

function HelpDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-slate-900/25" onClick={onClose} />
      <aside className="glass-strong page-in absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-line shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="flex items-center gap-2 font-semibold"><BookOpen className="size-4 text-brand-600" />Help & glossary</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-muted hover:bg-subtle-2"><X className="size-4" /></button>
        </div>
        <div className="space-y-6 overflow-y-auto px-6 py-5 text-sm">
          <section>
            <h3 className="mb-2 font-semibold">What this app does</h3>
            <p className="text-muted">Nexora estimates how likely a browsing session is to end in a purchase, using three signals: <b className="text-ink">product pages viewed</b>, <b className="text-ink">time on product pages</b> and <b className="text-ink">visitor type</b>. The score is made at the <b className="text-ink">end of the session, before the purchase outcome is known</b>.</p>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">Quick start</h3>
            <ol className="list-decimal space-y-1 pl-5 text-muted">
              <li>Open <b className="text-ink">Session Explorer</b> and pick a sample session.</li>
              <li>Click <b className="text-ink">Predict</b> to score it, then try the <b className="text-ink">What-if simulator</b>.</li>
              <li>See how good the model really is on <b className="text-ink">Model Performance</b>.</li>
              <li>Study its mistakes in <b className="text-ink">Model Performance → Misclassified sessions</b>.</li>
            </ol>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">Glossary</h3>
            <dl className="space-y-3">
              {Object.entries(TERM_TITLES).map(([k, t]) => (
                <div key={k}><dt className="font-medium text-ink">{t}</dt><dd className="text-muted">{GLOSSARY[k]}</dd></div>
              ))}
            </dl>
          </section>
          <section className="rounded-xl bg-amber-50 p-4 text-amber-900">
            <Badge tone="warn">Important</Badge>
            <p className="mt-2">The model finds <i>associations</i> in historical data. Changing an input in the what-if simulator shows how the <i>model’s estimate</i> responds; it does not show what would cause a customer to buy.</p>
          </section>
        </div>
      </aside>
    </div>
  )
}

function ThemeButton() {
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  return (
    <button onClick={toggle} className="relative grid size-9 place-items-center overflow-hidden rounded-xl text-muted transition-colors hover:bg-subtle-2 hover:text-ink"
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
      <Sun className={cx('absolute size-5 transition-[transform,opacity] duration-300', dark ? 'rotate-0 opacity-100' : '-rotate-90 scale-50 opacity-0')} />
      <Moon className={cx('absolute size-5 transition-[transform,opacity] duration-300', dark ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 opacity-100')} />
    </button>
  )
}

function ProfileMenu({ open, setOpen, onHelp }: { open: boolean; setOpen: (o: boolean) => void; onHelp: () => void }) {
  const nav = useNavigate()
  const p = useProfile()
  const [editing, setEditing] = useState(false)
  const [confirmOut, setConfirmOut] = useState(false)
  const stats = useAsync(() => open ? Promise.all([api.history(), api.settings(), api.health()]) : Promise.resolve(null), [open])
  const [hist, settings, health] = stats.data ?? []
  const go = (to: string) => { nav(to); setOpen(false) }
  const item = 'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-subtle-2'
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="ml-1 flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-subtle-2" aria-label="User profile">
        <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 text-xs font-semibold text-white">{initials(p.name)}</span>
        <span className="hidden max-w-36 text-left text-xs leading-tight sm:block"><span className="block truncate font-medium text-ink">{p.name}</span><span className="block truncate text-muted">{p.team}</span></span>
        <ChevronDown className={cx('hidden size-4 text-faint transition-transform sm:block', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="card glass-strong page-in absolute right-0 top-12 w-80 overflow-hidden text-sm">
          <div className="flex items-center gap-3 border-b border-line p-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 font-semibold text-white">{initials(p.name)}</span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{p.name}</p>
              <p className="truncate text-xs text-muted">{p.role} · {p.team}</p>
              {p.email && <p className="truncate text-xs text-muted">{p.email}</p>}
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-2 border-b border-line p-3 text-center">
            <div className="rounded-xl bg-subtle p-2"><dt className="text-[11px] text-muted">Predictions</dt><dd className="tabular font-semibold">{hist ? num(hist.items.length) : '–'}</dd></div>
            <div className="rounded-xl bg-subtle p-2"><dt className="text-[11px] text-muted">Threshold</dt><dd className="tabular font-semibold">{settings ? pct(settings.threshold) : '–'}</dd></div>
            <div className="rounded-xl bg-subtle p-2"><dt className="text-[11px] text-muted">Model</dt><dd className="truncate font-semibold" title={health?.model_name}>{health ? (health.status === 'ok' ? 'Online' : health.status) : '–'}</dd></div>
          </dl>
          <div className="p-2">
            <button onClick={() => setEditing(true)} className={item}><UserRound className="size-4 text-muted" />Edit profile</button>
            <button onClick={() => go('/predict?tab=history')} className={item}><History className="size-4 text-muted" />My prediction history</button>
            <button onClick={() => go('/settings')} className={item}><Settings className="size-4 text-muted" />Settings</button>
            <button onClick={() => { onHelp(); setOpen(false) }} className={item}><HelpCircle className="size-4 text-muted" />Help & glossary</button>
            {!STANDALONE && <button onClick={() => window.open('http://localhost:8000/docs', '_blank')} className={item}><BookOpen className="size-4 text-muted" />API documentation</button>}
          </div>
          <div className="border-t border-line p-2">
            <button onClick={() => setConfirmOut(true)} className={cx(item, 'text-rose-600')}><LogOut className="size-4" />Sign out</button>
            <p className="px-3 pb-1 text-[11px] text-faint">Member since {new Date(p.since).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} · stored in this browser</p>
          </div>
        </div>
      )}
      <EditProfile open={editing} onClose={() => setEditing(false)} />
      <ConfirmDialog open={confirmOut} title="Sign out of Nexora?" body="Your prediction history and settings stay saved in this browser for when you sign back in." confirmLabel="Sign out"
        onClose={() => setConfirmOut(false)} onConfirm={() => { setConfirmOut(false); setOpen(false); saveProfile({ signedIn: false }); toast.success('Signed out') }} />
    </div>
  )
}

function EditProfile({ open, onClose }: { open: boolean; onClose: () => void }) {
  const p = useProfile()
  const [f, setF] = useState(p)
  useEffect(() => { if (open) setF(getProfile()) }, [open])
  const emailBad = !!f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)
  const save = () => {
    if (!f.name.trim() || emailBad) return
    saveProfile({ name: f.name.trim(), role: f.role.trim(), team: f.team.trim(), email: f.email.trim() }); toast.success('Profile updated'); onClose()
  }
  const field = (k: 'name' | 'role' | 'team' | 'email', label: string, err?: string) => (
    <label className="block space-y-1.5"><span className="label">{label}</span>
      <input className={cx('input', err && 'input-error')} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} type={k === 'email' ? 'email' : 'text'} />
      {err && <span className="text-xs text-rose-600">{err}</span>}</label>
  )
  return (
    <Modal open={open} onClose={onClose} title="Edit profile">
      <div className="space-y-4">
        {field('name', 'Name', !f.name.trim() ? 'Name is required' : undefined)}
        {field('role', 'Role')}
        {field('team', 'Team')}
        {field('email', 'Email (optional)', emailBad ? 'Enter a valid email address' : undefined)}
        <div className="flex justify-end gap-2 pt-1"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!f.name.trim() || emailBad}>Save</Button></div>
      </div>
    </Modal>
  )
}

/** Shown for the moment a page's code is being fetched. */
function PageLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <div className="h-8 w-64 animate-pulse rounded-xl bg-subtle-2" />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{[0, 1, 2, 3].map(i => <div key={i} className="card h-28 animate-pulse" />)}</div>
      <div className="card h-72 animate-pulse" />
    </div>
  )
}

import { useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'nexora-theme'
const EVENT = 'nexora-theme-change'

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches
export const getPref = (): ThemePref => { try { return (localStorage.getItem(KEY) as ThemePref) || 'light' } catch { return 'light' } }
export const resolve = (p: ThemePref): 'light' | 'dark' => (p === 'system' ? (systemDark() ? 'dark' : 'light') : p)

export function applyTheme(p: ThemePref) {
  document.documentElement.classList.toggle('dark', resolve(p) === 'dark')
}

export function setPref(p: ThemePref) {
  try { localStorage.setItem(KEY, p) } catch { /* storage unavailable: theme still applies for this visit */ }
  applyTheme(p)
  window.dispatchEvent(new Event(EVENT))
}

/** Current preference + resolved theme; follows OS changes when set to "system". */
export function useTheme() {
  const [pref, setP] = useState<ThemePref>(getPref)
  const [theme, setTheme] = useState(resolve(getPref()))
  useEffect(() => {
    const sync = () => { const p = getPref(); setP(p); setTheme(resolve(p)); applyTheme(p) }
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    window.addEventListener(EVENT, sync); mq.addEventListener('change', sync)
    return () => { window.removeEventListener(EVENT, sync); mq.removeEventListener('change', sync) }
  }, [])
  return { pref, theme, setPref, toggle: () => setPref(theme === 'dark' ? 'light' : 'dark') }
}

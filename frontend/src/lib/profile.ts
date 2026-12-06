import { useEffect, useState } from 'react'

/** Local analyst profile. Nexora has no accounts: this lives only in this browser. */
export interface Profile { name: string; role: string; team: string; email: string; since: string; signedIn: boolean; remember: boolean }
const KEY = 'nexora-profile'
const ACTIVE = 'nexora-active'
const EVENT = 'nexora-profile-change'
const DEFAULT: Profile = { name: 'Retail Analyst', role: 'Data analyst', team: 'Analytics team', email: '', since: new Date().toISOString(), signedIn: false, remember: true }

export function getProfile(): Profile {
  try {
    const p: Profile = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
    // "Remember me" off: the sign-in only lasts for this browser tab session.
    if (p.signedIn && !p.remember && !sessionStorage.getItem(ACTIVE)) p.signedIn = false
    return p
  } catch { return DEFAULT }
}
export function saveProfile(p: Partial<Profile>) {
  const next = { ...getProfile(), ...p }
  try { localStorage.setItem(KEY, JSON.stringify(next)); if (p.signedIn) sessionStorage.setItem(ACTIVE, '1') } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(EVENT))
  return next
}
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?'

export function useProfile() {
  const [p, setP] = useState(getProfile)
  useEffect(() => {
    const sync = () => setP(getProfile())
    window.addEventListener(EVENT, sync); window.addEventListener('storage', sync)
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync) }
  }, [])
  return p
}

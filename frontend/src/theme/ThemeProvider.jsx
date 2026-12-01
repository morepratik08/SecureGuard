import { useCallback, useEffect, useMemo, useState } from 'react'
import { ThemeContext } from './theme-context.js'

const STORAGE_KEY = 'secureguard.theme'
const VALID_THEMES = new Set(['light', 'dark'])

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light'
}

function readPreference() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return VALID_THEMES.has(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

function applyTheme(theme) {
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d1118' : '#101e35')
}

export function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState(readPreference)
  const [system, setSystem] = useState(systemTheme)
  const theme = preference === 'system' ? system : preference

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return undefined
    const update = (event) => setSystem(event.matches ? 'dark' : 'light')
    if (media.addEventListener) media.addEventListener('change', update)
    else media.addListener?.(update)
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', update)
      else media.removeListener?.(update)
    }
  }, [])

  useEffect(() => {
    function syncPreference(event) {
      if (event.key !== STORAGE_KEY && event.key !== null) return
      const stored = event.key === null ? null : event.newValue
      setPreferenceState(VALID_THEMES.has(stored) ? stored : 'system')
    }
    window.addEventListener('storage', syncPreference)
    return () => window.removeEventListener('storage', syncPreference)
  }, [])

  const setTheme = useCallback((nextTheme) => {
    if (nextTheme !== 'light' && nextTheme !== 'dark') return
    setPreferenceState(nextTheme)
    try { window.localStorage.setItem(STORAGE_KEY, nextTheme) } catch { /* Theme still applies for this session. */ }
  }, [])

  const resetThemeToSystem = useCallback(() => {
    setPreferenceState('system')
    try { window.localStorage.removeItem(STORAGE_KEY) } catch { /* System theme still applies for this session. */ }
  }, [])

  const toggleTheme = useCallback(() => setTheme(theme === 'dark' ? 'light' : 'dark'), [setTheme, theme])
  const value = useMemo(() => ({ theme, preference, setTheme, toggleTheme, resetThemeToSystem }), [theme, preference, setTheme, toggleTheme, resetThemeToSystem])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

import { useLayoutEffect, useState } from 'react'
import { PlayerIcon } from './PlayerIcon'

const themeKey = 'music-player-theme'

function initialTheme() {
  try {
    const saved = localStorage.getItem(themeKey)
    if (saved === 'dark' || saved === 'light') return saved
  } catch { /* In-memory theming remains available. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function Appearance() {
  const [theme, setTheme] = useState(initialTheme)
  const dark = theme === 'dark'
  const label = dark ? '切换到浅色' : '切换到深色'
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151522' : '#f7f7fc')
  }, [theme, dark])
  return <button type="button" aria-label={label} title={label} className="icon-button theme-switch" onClick={() => {
    const next = dark ? 'light' : 'dark'
    setTheme(next)
    try { localStorage.setItem(themeKey, next) } catch { /* Storage is optional. */ }
  }}>
    <PlayerIcon name={dark ? 'sun' : 'moon'} />
  </button>
}

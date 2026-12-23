'use client'

/** 'device' means no choice was made: the page follows the computer or phone. */
export type Theme = 'light' | 'dark' | 'device'

export function chosenTheme(): Theme {
  const theme = document.documentElement.dataset.theme
  return theme === 'light' || theme === 'dark' ? theme : 'device'
}

/** The choice is a cookie, so the server sends the right theme and nothing flashes. */
export function chooseTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'device') delete root.dataset.theme
  else root.dataset.theme = theme
  document.cookie = `theme=${theme}; path=/; max-age=${theme === 'device' ? 0 : 31536000}; samesite=lax`
}

/** Switches between light and dark on the pages for visitors. Logged-in users choose in the account menu. */
export function ThemeButton() {
  const change = () => {
    const device = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    const chosen = chosenTheme()
    chooseTheme((chosen === 'device' ? device : chosen) === 'dark' ? 'light' : 'dark')
  }
  return (
    <button className="icon-button" aria-label="Switch between light and dark" title="Light or dark" onClick={change}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M9 2a7 7 0 0 1 0 14z" fill="currentColor" />
      </svg>
    </button>
  )
}

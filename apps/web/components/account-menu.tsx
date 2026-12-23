'use client'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { LogoutButton } from './actions'
import { chooseTheme, chosenTheme, type Theme } from './theme-button'

const THEMES: { value: Theme; text: string }[] = [
  { value: 'light', text: 'Light' },
  { value: 'dark', text: 'Dark' },
  { value: 'device', text: 'Same as my device' },
]

/** The user's name at the top right. The browser closes a popover on Escape or a click outside it. */
export function AccountMenu({ name }: { name: string }) {
  const menu = useRef<HTMLDivElement>(null)
  const [theme, setTheme] = useState<Theme>('device')
  return (
    <>
      <button
        className="icon-button"
        popoverTarget="account-menu"
        aria-label={`${name} account menu`.trim()}
        title={name || 'Account'}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10" cy="6" r="4" />
          <path d="M2.5 18.5c0-4 3-6 7.5-6s7.5 2 7.5 6" strokeLinecap="round" />
        </svg>
        {name && <span className="user-name">{name}</span>}
        <svg width="9" height="20" viewBox="0 0 9 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m1 8 3.5 4L8 8" />
        </svg>
      </button>
      <div ref={menu} id="account-menu" className="account-menu" popover="auto" onToggle={() => setTheme(chosenTheme())}>
        <Link href="/settings" onClick={() => menu.current?.hidePopover()}>
          Account settings
        </Link>
        <fieldset>
          <legend>Theme</legend>
          {THEMES.map(({ value, text }) => (
            <label key={value}>
              <input
                type="radio"
                name="theme"
                checked={theme === value}
                onChange={() => {
                  chooseTheme(value)
                  setTheme(value)
                }}
              />
              {text}
            </label>
          ))}
        </fieldset>
        <LogoutButton />
      </div>
    </>
  )
}

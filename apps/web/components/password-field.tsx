'use client'
import { useId, useState, type ComponentProps } from 'react'

type Props = Omit<ComponentProps<'input'>, 'type' | 'id'> & { label: string; hint?: string; star?: boolean }

/** A password box with an eye button that shows what was typed. `star` marks it as required, as in docs/THEME.md. */
export function PasswordField({ label, hint, star = true, ...input }: Props) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const action = `${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`
  return (
    <div className="field">
      <label htmlFor={id}>
        <span className={star ? 'required' : undefined}>{label}</span>
      </label>
      <div className="password">
        <input
          {...input}
          id={id}
          type={shown ? 'text' : 'password'}
          aria-describedby={hint && `${id}-hint`}
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <button type="button" className="icon-button" aria-label={action} title={action} onClick={() => setShown(!shown)}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M1.5 10S4.5 4.5 10 4.5s8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S1.5 10 1.5 10z" />
            <circle cx="10" cy="10" r="2.5" />
            {shown && <path d="M3 17 17 3" />}
          </svg>
        </button>
      </div>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  )
}

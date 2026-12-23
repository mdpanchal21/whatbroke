const LABELS = {
  pending: 'Not finished',
  connected: 'Connected',
  error: 'Check failed',
  online: 'Online',
  offline: 'Offline',
  open: 'Open',
  back: 'Came back',
  fixed: 'Fixed',
}

const ICONS = {
  good: 'M5 8.2l2.1 2.1L11 6',
  bad: 'M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6',
  waiting: 'M8 4.8V8l2 1.6',
}

export const StatusIcon = ({ kind }: { kind: keyof typeof ICONS }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <circle cx="8" cy="8" r="6.6" />
    <path d={ICONS[kind]} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const GOOD = ['connected', 'online', 'fixed']

export function Status({ value }: { value: keyof typeof LABELS }) {
  const kind = value === 'pending' ? 'waiting' : GOOD.includes(value) ? 'good' : 'bad'
  return (
    <span className={`status ${value}`}>
      <StatusIcon kind={kind} />
      {LABELS[value]}
    </span>
  )
}

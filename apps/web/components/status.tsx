const LABELS = {
  pending: 'Not finished',
  connected: 'Connected',
  error: 'Check failed',
  online: 'Online',
  offline: 'Offline',
}

export function Status({ value }: { value: keyof typeof LABELS }) {
  return <span className={`status ${value}`}>{LABELS[value]}</span>
}

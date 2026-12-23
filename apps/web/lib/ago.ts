const UNITS = [
  [86_400, 'day'],
  [3_600, 'hour'],
  [60, 'minute'],
  [1, 'second'],
] as const

export function ago(seconds: number) {
  const [size, unit] = UNITS.find(([s]) => seconds >= s) ?? [1, 'second']
  const n = Math.max(0, Math.floor(seconds / size))
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`
}

export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']

// Status palette. Severity is a *state*, not a series, so these are reserved
// colours and every use is paired with a visible text label.
export const SEVERITY_STYLE = {
  CRITICAL: { mark: '#d03b3b', text: '#ef7a76', bg: 'rgba(208,59,59,0.16)', label: 'Critical' },
  HIGH: { mark: '#ec835a', text: '#ec835a', bg: 'rgba(236,131,90,0.15)', label: 'High' },
  MEDIUM: { mark: '#fab219', text: '#fab219', bg: 'rgba(250,178,25,0.14)', label: 'Medium' },
  LOW: { mark: '#8FA3D9', text: '#8FA3D9', bg: 'rgba(143,163,217,0.14)', label: 'Low' },
}

export const LICENSE_STYLE = {
  'network-copyleft': { mark: '#d03b3b', text: '#ef7a76', label: 'Network copyleft' },
  'strong-copyleft': { mark: '#ec835a', text: '#ec835a', label: 'Strong copyleft' },
  'weak-copyleft': { mark: '#fab219', text: '#fab219', label: 'Weak copyleft' },
  permissive: { mark: '#0ca30c', text: '#3fc23f', label: 'Permissive' },
  'public-domain': { mark: '#0ca30c', text: '#3fc23f', label: 'Public domain' },
}

export function severityStyle(s) {
  return SEVERITY_STYLE[s] || SEVERITY_STYLE.LOW
}

export function compactNumber(n) {
  if (n === null || n === undefined) return '—'
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)}M`
  return `${(n / 1_000_000_000).toFixed(1)}B`
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many || `${one}s`}`
}

export function riskScore(summary) {
  if (!summary) return 0
  return (summary.critical || 0) * 10 + (summary.high || 0) * 5 + (summary.medium || 0) * 2 + (summary.low || 0)
}

export function riskBand(summary) {
  if (!summary) return { label: 'Unknown', text: '#7C87B0', mark: '#7C87B0' }
  if (summary.critical > 0) return { label: 'Critical exposure', text: '#ef7a76', mark: '#d03b3b' }
  if (summary.high > 0) return { label: 'High exposure', text: '#ec835a', mark: '#ec835a' }
  if (summary.medium > 0 || summary.low > 0) return { label: 'Moderate exposure', text: '#fab219', mark: '#fab219' }
  return { label: 'No known exposure', text: '#3fc23f', mark: '#0ca30c' }
}

import { compactNumber, severityStyle, SEVERITIES, LICENSE_STYLE } from '../lib/format'

/** Hero number. No plot, so no hover layer — the value is the whole point. */
export function StatTile({ label, value, sub, accent = false, title }) {
  return (
    <div className="card p-4" title={title}>
      <p className="label">{label}</p>
      <p
        className={`mt-2 text-[28px] font-semibold leading-none tracking-tight ${
          accent ? 'text-gold-light' : 'text-ink'
        }`}
      >
        {value}
      </p>
      {sub && <p className="mt-1.5 text-[12.5px] leading-snug text-ink-secondary">{sub}</p>}
    </div>
  )
}

/**
 * Stacked severity bar. Status colours, 2px surface gaps between segments,
 * always accompanied by a labelled legend — never colour alone.
 */
export function SeverityBar({ counts, total, showLegend = true }) {
  const sum = total ?? SEVERITIES.reduce((a, s) => a + (counts[s] || 0), 0)
  if (!sum) {
    return (
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0ca30c]" aria-hidden="true" />
        <span className="text-[13px] font-medium text-[#3fc23f]">No known advisories on this path</span>
      </div>
    )
  }
  const present = SEVERITIES.filter((s) => counts[s] > 0)
  return (
    <div>
      <div
        className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-navy-700"
        role="img"
        aria-label={present.map((s) => `${counts[s]} ${severityStyle(s).label}`).join(', ')}
      >
        {present.map((s) => (
          <span
            key={s}
            className="h-full rounded-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(counts[s] / sum) * 100}%`, background: severityStyle(s).mark }}
          />
        ))}
      </div>
      {showLegend && (
        <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {present.map((s) => (
            <li key={s} className="flex items-center gap-1.5 text-[12px] text-ink-secondary">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: severityStyle(s).mark }}
                aria-hidden="true"
              />
              <span className="tabular-nums font-semibold text-ink">{counts[s]}</span>
              <span>{severityStyle(s).label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function SeverityChip({ severity }) {
  const st = severityStyle(severity)
  return (
    <span className="pill" style={{ background: st.bg, color: st.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: st.mark }} aria-hidden="true" />
      {st.label}
    </span>
  )
}

export function LicenseChip({ spdx, category }) {
  const st = LICENSE_STYLE[category] || LICENSE_STYLE.permissive
  return (
    <span className="pill" style={{ background: 'rgba(255,255,255,0.05)', color: st.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: st.mark }} aria-hidden="true" />
      {spdx}
    </span>
  )
}

export function EcosystemChip({ ecosystem }) {
  return (
    <span className="pill border border-white/10 bg-navy-700 text-ink-secondary">
      {ecosystem === 'npm' ? 'npm' : 'PyPI'}
    </span>
  )
}

export function HopBadge({ hops }) {
  return (
    <span
      className="pill border border-white/10 bg-navy-700 tabular-nums text-ink-secondary"
      title={hops === 0 ? 'Declared directly in the lockfile' : `${hops} hop${hops === 1 ? '' : 's'} from a direct dependency`}
    >
      {hops === 0 ? 'direct' : `${hops} hop${hops === 1 ? '' : 's'}`}
    </span>
  )
}

/** A resolved dependency chain, rendered so the entry point is obvious. */
export function Chain({ chain, terminal }) {
  if (!chain?.length) return null
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
      {chain.map((node, i) => {
        const last = i === chain.length - 1
        return (
          <li key={`${node}-${i}`} className="flex items-center gap-1">
            <span
              className={`mono rounded px-1.5 py-0.5 ${
                last
                  ? 'bg-[rgba(208,59,59,0.14)] text-[#ef7a76]'
                  : i === 0
                    ? 'bg-gold-dim text-gold-light'
                    : 'bg-navy-700 text-ink-secondary'
              }`}
            >
              {node}
            </span>
            {!last && <span className="text-ink-muted" aria-hidden="true">→</span>}
          </li>
        )
      })}
      {terminal && (
        <li className="flex items-center gap-1">
          <span className="text-ink-muted" aria-hidden="true">→</span>
          <span className="mono rounded bg-[rgba(208,59,59,0.2)] px-1.5 py-0.5 font-semibold text-[#ef7a76]">
            {terminal}
          </span>
        </li>
      )}
    </ol>
  )
}

export function Downloads({ value }) {
  return (
    <span className="tabular-nums text-ink-secondary" title={`${(value ?? 0).toLocaleString()} downloads/week`}>
      {compactNumber(value)}/wk
    </span>
  )
}

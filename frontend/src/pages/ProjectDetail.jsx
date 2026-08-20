import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../lib/api'
import { EmptyState, ErrorState, TableSkeleton } from '../components/States'
import { Chain, HopBadge, LicenseChip, SeverityBar, SeverityChip, StatTile } from '../components/Primitives'
import { SEVERITIES, riskBand, severityStyle } from '../lib/format'

const DEPTHS = [2, 3, 4, 5, 6]

function DepthControl({ depth, setDepth }) {
  return (
    <div className="flex items-center gap-2">
      <span className="label">Traversal depth</span>
      <div className="flex gap-1" role="group" aria-label="Traversal depth">
        {DEPTHS.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDepth(d)}
            aria-pressed={depth === d}
            className={`btn px-2.5 py-1 tabular-nums ${depth === d ? 'btn-active' : ''}`}
          >
            {d}
          </button>
        ))}
      </div>
    </div>
  )
}

function SeverityFilter({ active, toggle }) {
  return (
    <div className="flex items-center gap-2">
      <span className="label">Severity</span>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by severity">
        {SEVERITIES.map((s) => {
          const on = active.includes(s)
          const st = severityStyle(s)
          return (
            <button
              key={s}
              type="button"
              onClick={() => toggle(s)}
              aria-pressed={on}
              className="pill border transition-colors"
              style={{
                background: on ? st.bg : 'transparent',
                color: on ? st.text : '#7C87B0',
                borderColor: on ? 'transparent' : 'rgba(255,255,255,0.1)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: on ? st.mark : '#4A5A96' }} />
              {st.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function RiskTable({ rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <caption className="sr-only">
          Advisories reachable from this project, with the shortest dependency chain to each.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="th w-[30%]">Advisory</th>
            <th scope="col" className="th">Severity</th>
            <th scope="col" className="th">Vulnerable package</th>
            <th scope="col" className="th">Distance</th>
            <th scope="col" className="th">Shortest path from the lockfile</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={`${r.vulnerability}-${r.vulnerable_package}-${r.vulnerable_version}`}
              className="border-t border-white/[0.06] transition-colors hover:bg-navy-700/60"
            >
              <td className="td whitespace-nowrap">
                <a
                  href={r.reference}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mono font-semibold text-gold-light underline-offset-2 hover:underline"
                >
                  {r.vulnerability}
                </a>
                <p className="mt-1 whitespace-normal text-[12.5px] leading-relaxed text-ink-secondary">
                  {r.summary}
                </p>
              </td>
              <td className="td whitespace-nowrap">
                <SeverityChip severity={r.severity} />
                <p className="mt-1.5 text-[12px] tabular-nums text-ink-muted">CVSS {r.cvss}</p>
              </td>
              <td className="td whitespace-nowrap">
                <span className="mono text-ink">{r.vulnerable_package}</span>
                <p className="mono mt-0.5 text-ink-muted">{r.vulnerable_version}</p>
              </td>
              <td className="td whitespace-nowrap">
                <HopBadge hops={r.hops} />
                {r.distinct_paths > 1 && (
                  <p className="mt-1.5 text-[12px] text-ink-muted">{r.distinct_paths} paths</p>
                )}
              </td>
              <td className="td">
                <Chain chain={r.chain} />
                <p className="mt-1.5 text-[12px] text-ink-muted">
                  entered via <span className="mono text-ink-secondary">{r.entry_package}</span>
                  {r.entry_scope === 'dev' && ' (dev dependency)'}
                </p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ProjectDetail() {
  const { name } = useParams()
  const [depth, setDepth] = useState(4)
  const [severity, setSeverity] = useState([])

  const enc = encodeURIComponent(name)
  const sevQuery = severity.map((s) => `&severity=${s}`).join('')
  const summary = useApi(`/api/projects/${enc}?depth=${depth}`, [depth])
  const risks = useApi(`/api/projects/${enc}/risk-paths?depth=${depth}${sevQuery}`, [depth, sevQuery])
  const licences = useApi(`/api/projects/${enc}/licenses?depth=${depth}`, [depth])

  const toggle = (s) => setSeverity((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]))

  const counts = summary.data
    ? {
        CRITICAL: summary.data.critical,
        HIGH: summary.data.high,
        MEDIUM: summary.data.medium,
        LOW: summary.data.low,
      }
    : {}
  const band = riskBand(summary.data)

  if (summary.error?.status === 404) {
    return (
      <EmptyState
        title={`No project named “${name}”`}
        body="It may have been renamed, or the graph may not be seeded yet."
        action={<Link to="/" className="btn">Back to overview</Link>}
      />
    )
  }

  return (
    <div>
      <nav className="mb-4 text-[13px] text-ink-muted" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-ink">Overview</Link>
        <span className="px-1.5" aria-hidden="true">/</span>
        <span className="text-ink-secondary">{name}</span>
      </nav>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{name}</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-secondary">
            {summary.data?.description || 'Loading project…'}
          </p>
        </div>
        {summary.data && (
          <span className="pill" style={{ background: 'rgba(255,255,255,0.05)', color: band.text }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: band.mark }} aria-hidden="true" />
            {band.label}
          </span>
        )}
      </header>

      <section aria-label="Dependency counts" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Direct dependencies"
          value={summary.data?.direct_dependencies ?? '—'}
          sub="declared in the lockfile"
        />
        <StatTile
          label={`Transitive (≤${depth} hops)`}
          value={summary.data?.transitive_dependencies ?? '—'}
          sub="distinct versions reachable"
        />
        <StatTile
          label="Advisories reachable"
          value={summary.data?.vulnerabilities ?? '—'}
          accent={(summary.data?.vulnerabilities ?? 0) > 0}
          sub="published, on this path"
        />
        <div className="card p-4">
          <p className="label">Severity mix</p>
          <div className="mt-3">
            {summary.loading ? <div className="skeleton h-2.5 w-full rounded-full" /> : <SeverityBar counts={counts} />}
          </div>
        </div>
      </section>

      <section className="card mb-6" aria-label="Reachable advisories">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] px-4 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">Reachable advisories</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              Multi-hop traversal from every lockfile entry, shortest chain per advisory.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <SeverityFilter active={severity} toggle={toggle} />
            <DepthControl depth={depth} setDepth={setDepth} />
          </div>
        </div>

        {risks.loading && <TableSkeleton rows={5} cols={5} />}
        {risks.error && <div className="p-4"><ErrorState error={risks.error} onRetry={risks.retry} compact /></div>}
        {risks.data && risks.data.count === 0 && (
          <EmptyState
            icon="✓"
            title={severity.length ? 'Nothing matches this filter' : 'No reachable advisories'}
            body={
              severity.length
                ? 'Try widening the severity filter or increasing the traversal depth.'
                : `Nothing published is reachable within ${depth} hops of this lockfile. Increase the depth to look further.`
            }
          />
        )}
        {risks.data && risks.data.count > 0 && <RiskTable rows={risks.data.results} />}
      </section>

      <section className="card" aria-label="Licence exposure">
        <div className="border-b border-white/[0.06] px-4 py-3.5">
          <h2 className="text-[15px] font-semibold tracking-tight">Copyleft exposure</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            Copyleft licences reachable through the <em>runtime</em> tree only — dev dependencies are excluded.
          </p>
        </div>

        {licences.loading && <TableSkeleton rows={3} cols={3} />}
        {licences.error && (
          <div className="p-4"><ErrorState error={licences.error} onRetry={licences.retry} compact /></div>
        )}
        {licences.data && licences.data.count === 0 && (
          <EmptyState
            icon="✓"
            title="No copyleft exposure"
            body={`Every runtime dependency within ${depth} hops is permissively licensed.`}
          />
        )}
        {licences.data && licences.data.count > 0 && (
          <ul className="divide-y divide-white/[0.06]">
            {licences.data.results.map((r) => (
              <li key={`${r.license}-${r.package}`} className="flex flex-wrap items-center gap-4 px-4 py-3.5">
                <LicenseChip spdx={r.license} category={r.category} />
                <span className="mono text-ink">
                  {r.package}@{r.version}
                </span>
                <HopBadge hops={r.hops} />
                <div className="w-full lg:ml-auto lg:w-auto">
                  <Chain chain={r.chain} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

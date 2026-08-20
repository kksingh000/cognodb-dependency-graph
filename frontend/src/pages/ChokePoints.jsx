import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../lib/api'
import { EmptyState, ErrorState, TableSkeleton } from '../components/States'
import { Downloads, EcosystemChip } from '../components/Primitives'

export default function ChokePoints() {
  const [maxMaintainers, setMaxMaintainers] = useState(1)
  const [depth, setDepth] = useState(4)
  const { data, loading, error, retry } = useApi(
    `/api/analysis/bus-factor?depth=${depth}&max_maintainers=${maxMaintainers}&limit=30`,
    [depth, maxMaintainers],
  )

  const worst = data?.results?.[0]?.risk_score || 1

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-[22px] font-semibold tracking-tight">Maintainer choke points</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-secondary">
          Packages with a very small maintainer set that a large share of the graph sits on top of.
          This is where supply-chain incidents start — not at the top of the tree, but four levels
          down under a package nobody remembers installing.
        </p>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-6">
        <div className="flex items-center gap-2">
          <span className="label">Maintainers at most</span>
          <div className="flex gap-1" role="group" aria-label="Maximum maintainers">
            {[1, 2, 3].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setMaxMaintainers(n)}
                aria-pressed={maxMaintainers === n}
                className={`btn px-2.5 py-1 tabular-nums ${maxMaintainers === n ? 'btn-active' : ''}`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="label">Reach depth</span>
          <div className="flex gap-1" role="group" aria-label="Traversal depth">
            {[2, 3, 4, 5].map((d) => (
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
      </div>

      <section className="card overflow-hidden">
        {loading && <TableSkeleton rows={8} cols={5} />}
        {error && (
          <div className="p-4">
            <ErrorState error={error} onRetry={retry} compact />
          </div>
        )}
        {data && data.count === 0 && (
          <EmptyState
            icon="✓"
            title="No choke points at this threshold"
            body="Every package reachable from the portfolio has more than the selected number of maintainers."
          />
        )}
        {data && data.count > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <caption className="sr-only">
                Packages with few maintainers, ranked by how much of the portfolio depends on them.
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Package</th>
                  <th scope="col" className="th">Maintainers</th>
                  <th scope="col" className="th">Apps at risk</th>
                  <th scope="col" className="th">Dependent versions</th>
                  <th scope="col" className="th w-[28%]">Relative exposure</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((r) => (
                  <tr
                    key={`${r.ecosystem}:${r.package}`}
                    className="border-t border-white/[0.06] transition-colors hover:bg-navy-700/60"
                  >
                    <td className="td whitespace-nowrap">
                      <Link
                        to={`/explorer?q=${encodeURIComponent(r.package)}&pkg=${encodeURIComponent(r.package)}&eco=${r.ecosystem}`}
                        className="mono font-semibold text-ink underline-offset-2 hover:text-gold-light hover:underline"
                      >
                        {r.package}
                      </Link>
                      <div className="mt-1.5 flex items-center gap-2">
                        <EcosystemChip ecosystem={r.ecosystem} />
                        <Downloads value={r.weekly_downloads} />
                      </div>
                    </td>
                    <td className="td whitespace-nowrap">
                      <span
                        className="pill"
                        style={{
                          background: r.maintainer_count === 1 ? 'rgba(250,178,25,0.14)' : 'rgba(255,255,255,0.05)',
                          color: r.maintainer_count === 1 ? '#fab219' : '#A8B2D6',
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: r.maintainer_count === 1 ? '#fab219' : '#8FA3D9' }}
                          aria-hidden="true"
                        />
                        bus factor {r.maintainer_count}
                      </span>
                      <p className="mt-1.5 text-[12px] text-ink-muted">
                        {r.maintainers.map((m) => m.username).join(', ')}
                      </p>
                    </td>
                    <td className="td tabular-nums font-semibold">{r.projects_at_risk}</td>
                    <td className="td tabular-nums text-ink-secondary">{r.dependent_versions}</td>
                    <td className="td">
                      {/* Single-series magnitude bar: one hue, direct label, no legend needed. */}
                      <div className="flex items-center gap-3">
                        <div className="h-2 min-w-[60px] flex-1 overflow-hidden rounded-full bg-navy-700">
                          <div
                            className="h-full rounded-full bg-gold"
                            style={{ width: `${Math.max(4, (r.risk_score / worst) * 100)}%` }}
                          />
                        </div>
                        <span className="w-10 shrink-0 text-right text-[12px] tabular-nums text-ink-muted">
                          {Math.round((r.risk_score / worst) * 100)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="mt-4 max-w-3xl text-[12.5px] leading-relaxed text-ink-muted">
        Exposure is scored as <span className="mono">applications × 1000 + dependent versions</span>, so a
        package one application actually ships beats a package a thousand unused libraries import.
        Maintainer identities in this dataset are synthetic — the analysis is about graph shape, not people.
      </p>
    </div>
  )
}

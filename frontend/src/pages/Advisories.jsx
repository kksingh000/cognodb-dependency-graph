import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../lib/api'
import { EmptyState, ErrorState, TableSkeleton } from '../components/States'
import { SeverityBar, SeverityChip } from '../components/Primitives'
import { SEVERITIES, severityStyle } from '../lib/format'

export default function Advisories() {
  const [onlyExposed, setOnlyExposed] = useState(false)
  const { data, loading, error, retry } = useApi('/api/analysis/vulnerabilities?limit=200')

  const rows = useMemo(() => {
    if (!data) return []
    return onlyExposed ? data.filter((r) => r.exposed_projects > 0) : data
  }, [data, onlyExposed])

  const counts = useMemo(() => {
    const c = {}
    SEVERITIES.forEach((s) => (c[s] = 0))
    ;(data || []).forEach((r) => {
      if (c[r.severity] !== undefined) c[r.severity] += 1
    })
    return c
  }, [data])

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-[22px] font-semibold tracking-tight">Advisories</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-secondary">
          Every advisory in the graph, with the number of portfolio applications that can actually
          reach it. An advisory nothing reaches is not an emergency.
        </p>
      </header>

      {data && (
        <div className="card mb-5 p-5">
          <p className="label">Severity mix across {data.length} advisories</p>
          <div className="mt-3 max-w-xl">
            <SeverityBar counts={counts} />
          </div>
        </div>
      )}

      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setOnlyExposed((v) => !v)}
          aria-pressed={onlyExposed}
          className={`btn ${onlyExposed ? 'btn-active' : ''}`}
        >
          Only advisories the portfolio reaches
        </button>
        {data && (
          <span className="text-[13px] text-ink-muted">
            showing {rows.length} of {data.length}
          </span>
        )}
      </div>

      <section className="card overflow-hidden">
        {loading && <TableSkeleton rows={10} cols={4} />}
        {error && (
          <div className="p-4">
            <ErrorState error={error} onRetry={retry} compact />
          </div>
        )}
        {data && rows.length === 0 && (
          <EmptyState
            icon="✓"
            title="Nothing reaches the portfolio"
            body="No advisory in the graph is reachable from any application's lockfile within four hops."
          />
        )}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <caption className="sr-only">Advisories, their severity, affected packages and portfolio exposure.</caption>
              <thead>
                <tr>
                  <th scope="col" className="th w-[42%]">Advisory</th>
                  <th scope="col" className="th">Severity</th>
                  <th scope="col" className="th">Affected packages</th>
                  <th scope="col" className="th">Portfolio exposure</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-white/[0.06] transition-colors hover:bg-navy-700/60">
                    <td className="td">
                      <a
                        href={r.reference}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mono whitespace-nowrap font-semibold text-gold-light underline-offset-2 hover:underline"
                      >
                        {r.id}
                      </a>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-ink-secondary">{r.summary}</p>
                      <p className="mt-1.5 text-[12px] text-ink-muted">
                        {r.cwe} · published {r.published}
                      </p>
                    </td>
                    <td className="td whitespace-nowrap">
                      <SeverityChip severity={r.severity} />
                      <p className="mt-1.5 text-[12px] tabular-nums text-ink-muted">CVSS {r.cvss}</p>
                    </td>
                    <td className="td">
                      <ul className="flex flex-wrap gap-1.5">
                        {r.affected_packages.map((p) => (
                          <li key={p}>
                            <Link
                              to={`/explorer?q=${encodeURIComponent(p)}`}
                              className="mono rounded bg-navy-700 px-1.5 py-0.5 text-ink-secondary hover:text-gold-light"
                            >
                              {p}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="td whitespace-nowrap">
                      {r.exposed_projects > 0 ? (
                        <span
                          className="pill"
                          style={{
                            background: severityStyle(r.severity).bg,
                            color: severityStyle(r.severity).text,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ background: severityStyle(r.severity).mark }}
                            aria-hidden="true"
                          />
                          {r.exposed_projects} app{r.exposed_projects === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="pill border border-white/10 text-ink-muted">not reachable</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="mt-4 max-w-3xl text-[12.5px] leading-relaxed text-ink-muted">
        Advisory identifiers and the nature of each flaw are real. Severity bands, CVSS scores and
        fixed-in versions are simplified for this demo — use{' '}
        <a href="https://osv.dev" target="_blank" rel="noreferrer noopener" className="text-gold-light hover:underline">
          OSV
        </a>{' '}
        or the GitHub Advisory Database for real decisions.
      </p>
    </div>
  )
}

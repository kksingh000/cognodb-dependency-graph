import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApi } from '../lib/api'
import { CardSkeleton, EmptyState, ErrorState, TableSkeleton } from '../components/States'
import DependencyGraph, { GraphLegend } from '../components/DependencyGraph'
import { Downloads, EcosystemChip, HopBadge, LicenseChip, SeverityChip } from '../components/Primitives'
import { compactNumber } from '../lib/format'

function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function SearchPanel({ query, setQuery, selected, onSelect }) {
  const debounced = useDebounced(query.trim())
  const results = useApi(
    debounced.length >= 2 ? `/api/packages/search?q=${encodeURIComponent(debounced)}&limit=25` : null,
    [debounced],
    { skip: debounced.length < 2 },
  )

  return (
    <div className="card flex h-full flex-col">
      <div className="border-b border-white/[0.06] p-4">
        <label htmlFor="pkg-search" className="label">
          Find a package
        </label>
        <input
          id="pkg-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="lodash, minimatch, requests…"
          autoComplete="off"
          className="input mt-2"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {debounced.length < 2 && (
          <EmptyState
            icon="⌕"
            title="Search 545 packages"
            body="Type at least two characters. Try minimatch, requests, tailwindcss or pyyaml."
          />
        )}
        {results.loading && <TableSkeleton rows={5} cols={2} />}
        {results.error && (
          <div className="p-4">
            <ErrorState error={results.error} onRetry={results.retry} compact />
          </div>
        )}
        {results.data && results.data.length === 0 && (
          <EmptyState title="No matches" body={`Nothing in the graph matches “${debounced}”.`} />
        )}
        {results.data && results.data.length > 0 && (
          <ul className="divide-y divide-white/[0.06]">
            {results.data.map((p) => {
              const active = selected?.name === p.name && selected?.ecosystem === p.ecosystem
              return (
                <li key={`${p.ecosystem}:${p.name}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(p)}
                    className={`w-full px-4 py-3 text-left transition-colors ${
                      active ? 'bg-gold-dim' : 'hover:bg-navy-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className={`mono truncate font-semibold ${active ? 'text-gold-light' : 'text-ink'}`}>
                        {p.name}
                      </span>
                      <EcosystemChip ecosystem={p.ecosystem} />
                    </div>
                    <p className="mt-1 line-clamp-1 text-[12.5px] text-ink-secondary">{p.description}</p>
                    <p className="mt-1.5 flex items-center gap-3 text-[12px] text-ink-muted">
                      <Downloads value={p.weekly_downloads} />
                      {p.vulnerability_count > 0 && (
                        <span className="text-[#ef7a76]">
                          {p.vulnerability_count} advisor{p.vulnerability_count === 1 ? 'y' : 'ies'}
                        </span>
                      )}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

function PackagePanel({ selected }) {
  const [colorBy, setColorBy] = useState('risk')
  const [depth, setDepth] = useState(2)
  const path = selected ? `/api/packages/${selected.ecosystem}/${encodeURIComponent(selected.name)}` : null

  const detail = useApi(path, [], { skip: !selected })
  const graph = useApi(path ? `${path}/graph?depth=${depth}` : null, [depth], { skip: !selected })
  const blast = useApi(path ? `${path}/blast-radius?depth=4&limit=40` : null, [], { skip: !selected })

  const nodes = useMemo(() => graph.data?.nodes ?? [], [graph.data])
  const links = useMemo(() => graph.data?.links ?? [], [graph.data])

  if (!selected) {
    return (
      <div className="card flex min-h-[420px] items-center">
        <EmptyState
          icon="◇"
          title="Nothing selected"
          body="Pick a package on the left to see its neighbourhood, its maintainers, and everything that would break if it disappeared."
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* --- identity ------------------------------------------------------ */}
      <div className="card p-5">
        {detail.loading && <CardSkeleton lines={2} />}
        {detail.error && <ErrorState error={detail.error} onRetry={detail.retry} compact />}
        {detail.data && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="mono text-lg font-semibold tracking-tight text-ink">{detail.data.name}</h2>
                <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-secondary">
                  {detail.data.description}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <EcosystemChip ecosystem={detail.data.ecosystem} />
                <span className="pill border border-white/10 bg-navy-700 text-ink-secondary">
                  {compactNumber(detail.data.weekly_downloads)}/wk
                </span>
              </div>
            </div>

            <dl className="mt-5 grid gap-5 sm:grid-cols-3">
              <div>
                <dt className="label">Releases</dt>
                <dd className="mt-2 flex flex-wrap gap-1.5">
                  {[...detail.data.versions]
                    .sort((a, b) => (a.version < b.version ? 1 : -1))
                    .map((v) => (
                      <span
                        key={v.key}
                        className={`pill ${
                          v.is_latest
                            ? 'bg-gold-dim text-gold-light'
                            : 'border border-white/10 bg-navy-700 text-ink-secondary'
                        }`}
                        title={`published ${v.published}${v.is_latest ? ' — latest' : ''}`}
                      >
                        {v.version}
                      </span>
                    ))}
                </dd>
              </div>
              <div>
                <dt className="label">Maintainers</dt>
                <dd className="mt-2 flex flex-wrap gap-1.5">
                  {detail.data.maintainers.map((m) => (
                    <span
                      key={m.username}
                      className="pill border border-white/10 bg-navy-700 text-ink-secondary"
                      title={`${m.name} · ${m.role} · ${m.region}`}
                    >
                      {m.username}
                    </span>
                  ))}
                  {detail.data.maintainers.length === 1 && (
                    <span className="pill" style={{ background: 'rgba(250,178,25,0.14)', color: '#fab219' }}>
                      <span className="h-1.5 w-1.5 rounded-full bg-[#fab219]" aria-hidden="true" />
                      bus factor 1
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="label">Advisories</dt>
                <dd className="mt-2 flex flex-wrap gap-1.5">
                  {detail.data.vulnerabilities.length === 0 && (
                    <span className="text-[13px] text-[#3fc23f]">None published</span>
                  )}
                  {detail.data.vulnerabilities.map((v) => (
                    <span key={v.id} className="mono text-[12px] text-ink-secondary" title={v.summary}>
                      {v.id}
                    </span>
                  ))}
                </dd>
              </div>
            </dl>
          </>
        )}
      </div>

      {/* --- graph --------------------------------------------------------- */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] px-4 py-3.5">
          <div>
            <h3 className="text-[15px] font-semibold tracking-tight">Neighbourhood</h3>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              Upstream and downstream at once. Drag a node; hover for detail.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="label">Colour by</span>
              <div className="flex gap-1" role="group" aria-label="Colour nodes by">
                {[
                  ['risk', 'Risk'],
                  ['licence', 'Licence'],
                ].map(([v, l]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setColorBy(v)}
                    aria-pressed={colorBy === v}
                    className={`btn px-2.5 py-1 ${colorBy === v ? 'btn-active' : ''}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="label">Depth</span>
              <div className="flex gap-1" role="group" aria-label="Neighbourhood depth">
                {[1, 2, 3].map((d) => (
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
        </div>

        {graph.loading && (
          <div className="flex h-[460px] items-center justify-center">
            <div className="text-center">
              <div className="skeleton mx-auto h-16 w-16 rounded-full" />
              <p className="mt-4 text-[13px] text-ink-muted">Walking the graph…</p>
            </div>
          </div>
        )}
        {graph.error && (
          <div className="p-4">
            <ErrorState error={graph.error} onRetry={graph.retry} compact />
          </div>
        )}
        {graph.data && nodes.length <= 1 && (
          <EmptyState
            title="Isolated package"
            body="Nothing in the graph depends on this package, and it declares no dependencies of its own."
          />
        )}
        {graph.data && nodes.length > 1 && (
          <>
            <DependencyGraph nodes={nodes} links={links} colorBy={colorBy} />
            <div className="border-t border-white/[0.06] px-4 py-3">
              <GraphLegend colorBy={colorBy} />
            </div>
          </>
        )}
      </div>

      {/* --- blast radius --------------------------------------------------- */}
      <div className="card">
        <div className="border-b border-white/[0.06] px-4 py-3.5">
          <h3 className="text-[15px] font-semibold tracking-tight">Blast radius</h3>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            Reverse traversal — everything that would be affected if this package were yanked or compromised.
          </p>
        </div>

        {blast.loading && <TableSkeleton rows={4} cols={3} />}
        {blast.error && (
          <div className="p-4">
            <ErrorState error={blast.error} onRetry={blast.retry} compact />
          </div>
        )}
        {blast.data && (
          <div className="grid gap-px bg-white/[0.06] md:grid-cols-2">
            <div className="bg-navy-800 p-4">
              <p className="label">Applications affected</p>
              {blast.data.affected_projects.length === 0 ? (
                <p className="mt-3 text-[13px] text-ink-secondary">
                  No application in the portfolio reaches this package.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {blast.data.affected_projects.map((p) => (
                    <li key={p.project} className="flex items-center justify-between gap-3">
                      <span className="text-[13px] text-ink">
                        {p.project} <span className="text-ink-muted">· {p.team}</span>
                      </span>
                      <HopBadge hops={p.hops} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="bg-navy-800 p-4">
              <p className="label">
                Dependent packages ({blast.data.dependent_packages.length})
              </p>
              {blast.data.dependent_packages.length === 0 ? (
                <p className="mt-3 text-[13px] text-ink-secondary">Nothing depends on this package.</p>
              ) : (
                <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                  {blast.data.dependent_packages.map((p) => (
                    <li key={`${p.ecosystem}:${p.package}`} className="flex items-center justify-between gap-3">
                      <span className="mono truncate text-ink-secondary">{p.package}</span>
                      <HopBadge hops={p.hops} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function Explorer() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') || '')
  const [selected, setSelected] = useState(
    params.get('pkg') && params.get('eco')
      ? { name: params.get('pkg'), ecosystem: params.get('eco') }
      : null,
  )

  const select = (p) => {
    setSelected(p)
    setParams({ q: query, pkg: p.name, eco: p.ecosystem }, { replace: true })
  }

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-[22px] font-semibold tracking-tight">Explorer</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-secondary">
          Search the graph, then walk it in both directions. Downstream answers “what does this pull
          in”; upstream answers the question that matters during an incident — “who is standing on
          this”.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-6 lg:h-[calc(100vh-6rem)]">
          <SearchPanel query={query} setQuery={setQuery} selected={selected} onSelect={select} />
        </div>
        <PackagePanel selected={selected} />
      </div>
    </div>
  )
}

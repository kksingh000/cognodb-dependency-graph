import { Link } from 'react-router-dom'
import { useApi } from '../lib/api'
import { CardSkeleton, EmptyState, ErrorState } from '../components/States'
import { SeverityBar, StatTile } from '../components/Primitives'
import { compactNumber, riskBand } from '../lib/format'

function PageHeader() {
  return (
    <header className="mb-7">
      <h1 className="text-[22px] font-semibold tracking-tight">Portfolio overview</h1>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-secondary">
        Eight applications, their resolved dependency trees, and every published advisory reachable
        through them. Each figure below is a graph traversal, not a join.
      </p>
    </header>
  )
}

function ProjectCard({ project }) {
  const { data, loading, error } = useApi(`/api/projects/${encodeURIComponent(project.name)}?depth=4`)
  const band = riskBand(data)
  const counts = data
    ? { CRITICAL: data.critical, HIGH: data.high, MEDIUM: data.medium, LOW: data.low }
    : {}

  return (
    <Link
      to={`/projects/${encodeURIComponent(project.name)}`}
      className="card card-hover flex flex-col gap-4 p-5 animate-fadein"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold tracking-tight">{project.name}</p>
          <p className="mt-0.5 truncate text-[12.5px] text-ink-muted">
            {project.team} · {project.stack}
          </p>
        </div>
        {!loading && !error && (
          <span
            className="pill shrink-0"
            style={{ background: 'rgba(255,255,255,0.05)', color: band.text }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: band.mark }} aria-hidden="true" />
            {band.label}
          </span>
        )}
      </div>

      <p className="line-clamp-2 text-[13px] leading-relaxed text-ink-secondary">{project.description}</p>

      {loading && <div className="skeleton h-2.5 w-full rounded-full" />}
      {error && <p className="text-[12.5px] text-[#ef7a76]">Could not load risk summary.</p>}
      {data && (
        <>
          <SeverityBar counts={counts} />
          <dl className="mt-1 flex gap-6 border-t border-white/[0.06] pt-3 text-[12.5px]">
            <div>
              <dt className="text-ink-muted">Direct</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{data.direct_dependencies}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Transitive</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{data.transitive_dependencies}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Advisories</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{data.vulnerabilities}</dd>
            </div>
          </dl>
        </>
      )}
    </Link>
  )
}

export default function Overview() {
  const stats = useApi('/api/stats')
  const projects = useApi('/api/projects')

  return (
    <div>
      <PageHeader />

      <section aria-label="Graph size" className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.loading &&
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="card p-4">
              <div className="skeleton h-3 w-16" />
              <div className="skeleton mt-3 h-7 w-20" />
            </div>
          ))}
        {stats.data && (
          <>
            <StatTile label="Packages" value={compactNumber(stats.data.nodes.Package || 0)} />
            <StatTile label="Versions" value={compactNumber(stats.data.nodes.Version || 0)} />
            <StatTile
              label="Dependency edges"
              value={compactNumber(stats.data.relationships.DEPENDS_ON || 0)}
            />
            <StatTile label="Maintainers" value={compactNumber(stats.data.nodes.Maintainer || 0)} />
            <StatTile
              label="Advisories"
              value={compactNumber(stats.data.nodes.Vulnerability || 0)}
              accent
            />
          </>
        )}
      </section>

      {stats.error && <ErrorState error={stats.error} onRetry={stats.retry} />}

      <section aria-label="Projects">
        <h2 className="mb-3 text-[15px] font-semibold tracking-tight">Applications</h2>

        {projects.loading && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        )}

        {projects.error && <ErrorState error={projects.error} onRetry={projects.retry} />}

        {projects.data && projects.data.length === 0 && (
          <EmptyState
            title="The graph is empty"
            body="No Project nodes were found. Run `python -m scripts.seed` against your CognoDB instance to load the dataset."
          />
        )}

        {projects.data && projects.data.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.data.map((p) => (
              <ProjectCard key={p.name} project={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

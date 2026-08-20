/**
 * The three states every data view has to render. Centralised so that a new
 * page cannot accidentally ship without them.
 */

export function Skeleton({ className = '' }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />
}

// Varied widths so the placeholder reads as content arriving, not as a bar chart.
const SKELETON_WIDTHS = ['w-2/5', 'w-1/4', 'w-1/6', 'w-1/3', 'w-1/5']

export function TableSkeleton({ rows = 6, cols = 4 }) {
  return (
    <div className="space-y-3 p-4" role="status" aria-label="Loading results">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className={`h-5 ${SKELETON_WIDTHS[(r + c) % SKELETON_WIDTHS.length]}`} />
          ))}
        </div>
      ))}
    </div>
  )
}

export function CardSkeleton({ lines = 3 }) {
  return (
    <div className="card p-5" role="status" aria-label="Loading">
      <span className="sr-only">Loading…</span>
      <Skeleton className="mb-4 h-4 w-1/3" />
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={`mb-2 h-3 ${i % 2 ? 'w-2/3' : 'w-5/6'}`} />
      ))}
    </div>
  )
}

export function EmptyState({ title, body, icon = '◇', action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center animate-fadein">
      <div
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-navy-700 text-xl text-gold"
        aria-hidden="true"
      >
        {icon}
      </div>
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      {body && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, compact = false }) {
  const isDb = error?.kind === 'database_unavailable' || error?.kind === 'network'
  return (
    <div
      role="alert"
      className={`animate-fadein rounded-xl border border-[#d03b3b]/40 bg-[rgba(208,59,59,0.08)] ${
        compact ? 'p-4' : 'p-6'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[rgba(208,59,59,0.2)] text-[13px] font-bold text-[#ef7a76]"
        >
          !
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#ef7a76]">
            {isDb ? 'Database unavailable' : 'Something went wrong'}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
            {error?.message || 'Unexpected error.'}
          </p>
          {error?.hint && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">{error.hint}</p>}
          {onRetry && (
            <button type="button" onClick={onRetry} className="btn mt-4">
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

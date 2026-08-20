import { NavLink, Outlet } from 'react-router-dom'
import { useApi } from '../lib/api'

const NAV = [
  { to: '/', label: 'Overview', end: true, hint: 'Portfolio risk at a glance' },
  { to: '/explorer', label: 'Explorer', hint: 'Search packages, walk the graph' },
  { to: '/choke-points', label: 'Choke points', hint: 'Single-maintainer packages' },
  { to: '/advisories', label: 'Advisories', hint: 'Every advisory in the graph' },
]

function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <path d="M16 11 L7 21 M16 11 L25 21" stroke="#C9A84C" strokeWidth="2" />
      <circle cx="16" cy="7" r="4" fill="#C9A84C" />
      <circle cx="7" cy="25" r="4" fill="#C9A84C" />
      <circle cx="25" cy="25" r="4" fill="#d03b3b" />
    </svg>
  )
}

/** Persistent connection banner: the database's state is never a mystery. */
function ConnectionBanner() {
  const { data, error } = useApi('/health')
  const db = data?.database
  if (error || (db && !db.connected)) {
    const detail = db?.detail || error?.message
    return (
      <div
        role="status"
        className="border-b border-[#d03b3b]/40 bg-[rgba(208,59,59,0.12)] px-6 py-2.5 text-[13px] text-[#ef7a76]"
      >
        <span className="font-semibold">CognoDB unreachable.</span>{' '}
        <span className="text-ink-secondary">{detail} Results below may be stale or empty.</span>
      </div>
    )
  }
  return null
}

export default function Layout() {
  return (
    <div className="flex min-h-full flex-col">
      <ConnectionBanner />
      <div className="flex flex-1 flex-col lg:flex-row">
        <aside className="shrink-0 border-b border-white/[0.07] bg-navy-800/60 lg:w-60 lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-2.5 px-5 py-5">
            <Logo />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold leading-tight tracking-tight">DepGraph</p>
              <p className="text-[11px] leading-tight text-ink-muted">supply-chain risk graph</p>
            </div>
          </div>

          <nav className="px-3 pb-4" aria-label="Primary">
            <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
              {NAV.map((item) => (
                <li key={item.to} className="shrink-0">
                  <NavLink
                    to={item.to}
                    end={item.end}
                    title={item.hint}
                    className={({ isActive }) =>
                      `block rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-gold-dim text-gold-light'
                          : 'text-ink-secondary hover:bg-navy-700 hover:text-ink'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="hidden px-5 pb-5 lg:block">
            <p className="text-[11px] leading-relaxed text-ink-muted">
              openCypher over Bolt, served by CognoDB. Every view here is one traversal.
            </p>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-5 py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

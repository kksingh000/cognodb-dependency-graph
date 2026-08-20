import { useEffect, useMemo, useRef, useState } from 'react'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force'
import { LICENSE_STYLE, severityStyle } from '../lib/format'

const NODE_R = 6
const ROOT_R = 10

function nodeColor(n, colorBy) {
  if (n.root) return '#C9A84C'
  if (colorBy === 'licence') {
    return (LICENSE_STYLE[n.license_category] || LICENSE_STYLE.permissive).mark
  }
  if (!n.vulnerabilities) return '#4A5A96'
  if (n.max_cvss >= 9) return severityStyle('CRITICAL').mark
  if (n.max_cvss >= 7) return severityStyle('HIGH').mark
  if (n.max_cvss >= 4) return severityStyle('MEDIUM').mark
  return severityStyle('LOW').mark
}

/**
 * Force-directed dependency neighbourhood.
 *
 * d3-force computes the layout; React owns the SVG. Keeping the two separate
 * means no direct DOM mutation and no reconciliation fights.
 */
export default function DependencyGraph({ nodes, links, colorBy = 'risk', onSelect, height = 460 }) {
  const wrapRef = useRef(null)
  const [size, setSize] = useState({ w: 900, h: height })
  const [tick, setTick] = useState(0)
  const [hover, setHover] = useState(null)
  const [drag, setDrag] = useState(null)
  const simRef = useRef(null)

  // Copy into fresh objects: d3-force mutates what you hand it.
  const graph = useMemo(() => {
    const ns = nodes.map((n) => ({ ...n }))
    const byId = new Map(ns.map((n) => [n.id, n]))
    const ls = links
      .filter((l) => byId.has(l.source) && byId.has(l.target))
      .map((l) => ({ ...l }))
    return { ns, ls }
  }, [nodes, links])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.max(320, entry.contentRect.width), h: height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [height])

  useEffect(() => {
    const { ns, ls } = graph
    if (!ns.length) return
    const sim = forceSimulation(ns)
      .force('link', forceLink(ls).id((d) => d.id).distance(58).strength(0.5))
      .force('charge', forceManyBody().strength(-190).distanceMax(420))
      .force('center', forceCenter(size.w / 2, size.h / 2))
      .force('collide', forceCollide().radius((d) => (d.root ? ROOT_R : NODE_R) + 7))
      .force('x', forceX(size.w / 2).strength(0.045))
      .force('y', forceY(size.h / 2).strength(0.08))
      .alpha(1)
    simRef.current = sim
    let raf = 0
    sim.on('tick', () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => setTick((t) => t + 1))
    })
    return () => {
      sim.stop()
      cancelAnimationFrame(raf)
      simRef.current = null
    }
  }, [graph, size.w, size.h])

  // --- drag ---------------------------------------------------------------
  useEffect(() => {
    if (!drag) return
    const svg = wrapRef.current?.querySelector('svg')
    if (!svg) return
    const move = (e) => {
      const pt = svg.getBoundingClientRect()
      drag.node.fx = e.clientX - pt.left
      drag.node.fy = e.clientY - pt.top
      simRef.current?.alphaTarget(0.24).restart()
    }
    const up = () => {
      drag.node.fx = null
      drag.node.fy = null
      simRef.current?.alphaTarget(0)
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [drag])

  const { ns, ls } = graph
  const hoveredId = hover?.id
  const connected = useMemo(() => {
    if (!hoveredId) return null
    const set = new Set([hoveredId])
    ls.forEach((l) => {
      const s = l.source.id ?? l.source
      const t = l.target.id ?? l.target
      if (s === hoveredId) set.add(t)
      if (t === hoveredId) set.add(s)
    })
    return set
  }, [hoveredId, ls])

  return (
    <div ref={wrapRef} className="relative w-full select-none" style={{ height }}>
      <svg
        width={size.w}
        height={size.h}
        role="img"
        aria-label={`Dependency neighbourhood: ${ns.length} versions, ${ls.length} edges`}
        className="touch-none"
        data-tick={tick}
      >
        <defs>
          <marker id="dg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#31407A" />
          </marker>
        </defs>

        <g>
          {ls.map((l, i) => {
            const s = l.source
            const t = l.target
            if (!s?.x || !t?.x) return null
            const dim = connected && !(connected.has(s.id) && connected.has(t.id))
            return (
              <line
                key={i}
                x1={s.x}
                y1={s.y}
                x2={t.x}
                y2={t.y}
                stroke={l.scope === 'dev' ? '#2B3A78' : '#31407A'}
                strokeWidth={2}
                strokeDasharray={l.scope === 'runtime' ? undefined : '3 3'}
                opacity={dim ? 0.16 : 0.85}
                markerEnd="url(#dg-arrow)"
              />
            )
          })}
        </g>

        <g>
          {ns.map((n) => {
            if (n.x === undefined) return null
            const dim = connected && !connected.has(n.id)
            const r = n.root ? ROOT_R : NODE_R + Math.min(3, (n.vulnerabilities || 0))
            return (
              <g
                key={n.id}
                transform={`translate(${n.x},${n.y})`}
                opacity={dim ? 0.2 : 1}
                className="cursor-pointer"
                onPointerEnter={() => setHover(n)}
                onPointerLeave={() => setHover((h) => (h?.id === n.id ? null : h))}
                onPointerDown={(e) => {
                  e.preventDefault()
                  setDrag({ node: n })
                }}
                onClick={() => onSelect?.(n)}
              >
                {/* 2px surface ring keeps overlapping marks separable */}
                <circle r={r + 2} fill="#101735" />
                <circle
                  r={r}
                  fill={nodeColor(n, colorBy)}
                  stroke={n.root ? '#E3C978' : 'rgba(255,255,255,0.16)'}
                  strokeWidth={n.root ? 2 : 1}
                />
                {(n.root || n.vulnerabilities > 0) && (
                  <text
                    y={-r - 7}
                    textAnchor="middle"
                    className="pointer-events-none fill-[#A8B2D6] text-[10px] font-medium"
                  >
                    {n.package}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute z-20 max-w-[240px] rounded-lg border border-white/10 bg-navy-900/95 p-3 shadow-xl backdrop-blur"
          style={{
            left: Math.min(Math.max(8, hover.x + 14), size.w - 250),
            top: Math.min(Math.max(8, hover.y + 14), size.h - 110),
          }}
          role="tooltip"
        >
          <p className="mono font-semibold text-ink">
            {hover.package}@{hover.version}
          </p>
          <dl className="mt-1.5 space-y-0.5 text-[12px] text-ink-secondary">
            <div className="flex justify-between gap-4">
              <dt>Ecosystem</dt>
              <dd className="text-ink">{hover.ecosystem === 'npm' ? 'npm' : 'PyPI'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Licence</dt>
              <dd className="text-ink">{hover.license || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Advisories</dt>
              <dd className={hover.vulnerabilities ? 'font-semibold text-[#ef7a76]' : 'text-ink'}>
                {hover.vulnerabilities || 0}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  )
}

export function GraphLegend({ colorBy }) {
  const items =
    colorBy === 'licence'
      ? [
          { c: '#C9A84C', l: 'Selected package' },
          { c: LICENSE_STYLE.permissive.mark, l: 'Permissive' },
          { c: LICENSE_STYLE['weak-copyleft'].mark, l: 'Weak copyleft' },
          { c: LICENSE_STYLE['strong-copyleft'].mark, l: 'Strong copyleft' },
          { c: LICENSE_STYLE['network-copyleft'].mark, l: 'Network copyleft' },
        ]
      : [
          { c: '#C9A84C', l: 'Selected package' },
          { c: '#4A5A96', l: 'No advisory' },
          { c: severityStyle('MEDIUM').mark, l: 'CVSS 4–6.9' },
          { c: severityStyle('HIGH').mark, l: 'CVSS 7–8.9' },
          { c: severityStyle('CRITICAL').mark, l: 'CVSS 9+' },
        ]
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((i) => (
        <li key={i.l} className="flex items-center gap-1.5 text-[12px] text-ink-secondary">
          <span className="h-2 w-2 rounded-full" style={{ background: i.c }} aria-hidden="true" />
          {i.l}
        </li>
      ))}
      <li className="flex items-center gap-1.5 text-[12px] text-ink-muted">
        <svg width="18" height="6" aria-hidden="true">
          <line x1="0" y1="3" x2="18" y2="3" stroke="#2B3A78" strokeWidth="2" strokeDasharray="3 3" />
        </svg>
        dev / optional edge
      </li>
    </ul>
  )
}

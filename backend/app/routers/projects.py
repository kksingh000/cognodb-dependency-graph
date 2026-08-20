from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from .. import queries as Q
from ..db import run_query

router = APIRouter(prefix="/api/projects", tags=["projects"])

SEVERITIES = {"CRITICAL", "HIGH", "MEDIUM", "LOW"}
LICENSE_CATEGORIES = {
    "permissive", "weak-copyleft", "strong-copyleft", "network-copyleft", "public-domain",
}


@router.get("")
def list_projects() -> list[dict]:
    return run_query(Q.LIST_PROJECTS)


@router.get("/{name}")
def project_summary(name: str, depth: int = Query(4, ge=1, le=6)) -> dict:
    d = Q.pick_depth(depth)
    rows = run_query(Q.project_summary(d), {"project": name})
    if not rows:
        raise HTTPException(status_code=404, detail=f"No project named '{name}'.")
    return {**rows[0], "depth": d}


@router.get("/{name}/risk-paths")
def project_risk_paths(
    name: str,
    depth: int = Query(4, ge=1, le=6, description="Maximum transitive hops to walk."),
    severity: list[str] | None = Query(None, description="Filter to these severities."),
    limit: int = Query(100, ge=1, le=500),
) -> dict:
    """Multi-hop traversal: every advisory reachable from this project's lockfile.

    Returns the shortest chain to each (vulnerable version, advisory) pair, so a
    reviewer can see *which* direct dependency dragged the flaw in.
    """
    d = Q.pick_depth(depth)
    sev = None
    if severity:
        sev = [s.upper() for s in severity]
        bad = set(sev) - SEVERITIES
        if bad:
            raise HTTPException(status_code=422, detail=f"Unknown severity: {sorted(bad)}")

    rows = run_query(
        Q.risk_paths(d),
        {"project": name, "severities": sev, "limit": limit},
    )
    return {"project": name, "depth": d, "count": len(rows), "results": rows}


@router.get("/{name}/licenses")
def project_license_exposure(
    name: str,
    depth: int = Query(4, ge=1, le=6),
    category: list[str] | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
) -> dict:
    """Copyleft licences reachable through the runtime dependency tree."""
    d = Q.pick_depth(depth)
    cats = [c.lower() for c in category] if category else [
        "weak-copyleft", "strong-copyleft", "network-copyleft",
    ]
    bad = set(cats) - LICENSE_CATEGORIES
    if bad:
        raise HTTPException(status_code=422, detail=f"Unknown licence category: {sorted(bad)}")

    rows = run_query(
        Q.license_exposure(d),
        {"project": name, "categories": cats, "limit": limit},
    )
    return {"project": name, "depth": d, "categories": cats, "count": len(rows), "results": rows}

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from .. import queries as Q
from ..db import run_query

router = APIRouter(prefix="/api/packages", tags=["packages"])

ECOSYSTEMS = {"npm", "pypi"}


def _check_ecosystem(ecosystem: str) -> str:
    e = ecosystem.lower()
    if e not in ECOSYSTEMS:
        raise HTTPException(status_code=422, detail=f"Unknown ecosystem '{ecosystem}'.")
    return e


@router.get("/search")
def search(q: str = Query(..., min_length=1, max_length=80), limit: int = Query(25, ge=1, le=100)) -> list[dict]:
    return run_query(Q.SEARCH_PACKAGES, {"q": q, "limit": limit})


@router.get("/{ecosystem}/{name}")
def detail(ecosystem: str, name: str) -> dict:
    rows = run_query(Q.PACKAGE_DETAIL, {"ecosystem": _check_ecosystem(ecosystem), "name": name})
    if not rows:
        raise HTTPException(status_code=404, detail=f"No package '{name}' in {ecosystem}.")
    return rows[0]


@router.get("/{ecosystem}/{name}/blast-radius")
def blast_radius(
    ecosystem: str,
    name: str,
    depth: int = Query(4, ge=1, le=6),
    limit: int = Query(100, ge=1, le=500),
) -> dict:
    """Reverse traversal: everything that would be affected if this package broke.

    Relational schemas can answer "what does X depend on" with a join. Answering
    "what depends on X, transitively, and how far away is it" is the direction
    that hurts, and it is the direction that matters during an incident.
    """
    e = _check_ecosystem(ecosystem)
    d = Q.pick_depth(depth)
    params = {"ecosystem": e, "name": name, "limit": limit}
    packages = run_query(Q.blast_radius(d), params)
    projects = run_query(Q.blast_radius_projects(d), {"ecosystem": e, "name": name})
    return {
        "package": name,
        "ecosystem": e,
        "depth": d,
        "dependent_packages": packages,
        "affected_projects": projects,
    }


@router.get("/{ecosystem}/{name}/graph")
def neighbourhood(
    ecosystem: str,
    name: str,
    depth: int = Query(2, ge=1, le=4),
) -> dict:
    """Node/link payload for the graph explorer: upstream and downstream at once."""
    e = _check_ecosystem(ecosystem)
    d = Q.pick_depth(depth)
    rows = run_query(Q.neighbourhood(d), {"ecosystem": e, "name": name})
    if not rows:
        raise HTTPException(status_code=404, detail=f"No package '{name}' in {ecosystem}.")
    return {"package": name, "ecosystem": e, "depth": d, **rows[0]}

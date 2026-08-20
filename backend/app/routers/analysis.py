from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from .. import queries as Q
from ..db import run_query

router = APIRouter(prefix="/api/analysis", tags=["analysis"])


@router.get("/bus-factor")
def bus_factor(
    depth: int = Query(4, ge=1, le=6),
    max_maintainers: int = Query(1, ge=1, le=5),
    limit: int = Query(25, ge=1, le=200),
) -> dict:
    """Maintainer choke points.

    Combines two things a relational schema keeps far apart: a count over the
    maintainer edge, and a transitive reachability count over the dependency
    edge. Packages with a single maintainer that a lot of the graph sits on top
    of are where a supply-chain incident starts.
    """
    d = Q.pick_depth(depth)
    rows = run_query(
        Q.bus_factor(d),
        {"depth": d, "max_maintainers": max_maintainers, "limit": limit},
    )
    return {"depth": d, "max_maintainers": max_maintainers, "count": len(rows), "results": rows}


@router.get("/path")
def shortest_path(
    from_ecosystem: str = Query(..., alias="fromEcosystem"),
    from_name: str = Query(..., alias="from"),
    to_ecosystem: str = Query(..., alias="toEcosystem"),
    to_name: str = Query(..., alias="to"),
) -> dict:
    """Shortest dependency chain between two packages, in hops."""
    rows = run_query(
        Q.SHORTEST_DEP_PATH,
        {
            "from_ecosystem": from_ecosystem.lower(), "from_name": from_name,
            "to_ecosystem": to_ecosystem.lower(), "to_name": to_name,
        },
    )
    if not rows:
        return {"found": False, "from": from_name, "to": to_name, "nodes": [], "edges": [], "hops": None}
    return {"found": True, "from": from_name, "to": to_name, **rows[0]}


@router.get("/vulnerabilities")
def vulnerabilities(limit: int = Query(100, ge=1, le=500)) -> list[dict]:
    return run_query(Q.VULNERABILITY_LIST, {"limit": limit})


@router.get("/maintainers/{username}/network")
def maintainer_network(username: str, limit: int = Query(25, ge=1, le=200)) -> dict:
    rows = run_query(Q.MAINTAINER_NETWORK, {"username": username, "limit": limit})
    if rows is None:
        raise HTTPException(status_code=404, detail="Unknown maintainer.")
    return {"username": username, "peers": rows}

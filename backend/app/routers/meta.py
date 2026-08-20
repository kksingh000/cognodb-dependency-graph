from __future__ import annotations

from fastapi import APIRouter

from .. import queries as Q
from ..config import get_settings
from ..db import health, run_query

router = APIRouter(tags=["meta"])


@router.get("/health")
def get_health() -> dict:
    """Liveness + database reachability. Always 200 so the UI can render a banner."""
    settings = get_settings()
    return {"status": "ok", "env": settings.app_env, "database": health()}


@router.get("/api/stats")
def get_stats() -> dict:
    node_rows = run_query(Q.NODE_COUNTS)
    rel_rows = run_query(Q.REL_COUNTS)
    nodes = {r["label"]: r["count"] for r in (node_rows[0]["counts"] if node_rows else [])}
    rels = {r["type"]: r["count"] for r in (rel_rows[0]["counts"] if rel_rows else [])}
    return {
        "nodes": nodes,
        "relationships": rels,
        "total_nodes": sum(nodes.values()),
        "total_relationships": sum(rels.values()),
        "seeded": bool(nodes),
    }

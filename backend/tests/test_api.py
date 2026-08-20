"""API tests that run without a database.

`app.db.run_query` is the single choke point every route goes through, so
stubbing it exercises routing, validation, error translation and response
shaping with no CognoDB instance in the loop. `test_seed.py` covers the
dataset itself.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import queries as Q
from app.db import DatabaseUnavailable, QueryFailed
from app.main import app


@pytest.fixture
def client():
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def capture(monkeypatch):
    """Record (cypher, params) and return a canned result."""
    calls: list[tuple[str, dict]] = []
    result: list[dict] = []

    def fake(cypher, params=None):
        calls.append((cypher, params or {}))
        return result

    monkeypatch.setattr("app.db.run_query", fake)
    for module in ("meta", "projects", "packages", "analysis"):
        monkeypatch.setattr(f"app.routers.{module}.run_query", fake, raising=False)
    return calls, result


# --- health -----------------------------------------------------------------

def test_health_is_200_even_when_the_database_is_down(client, monkeypatch):
    def boom(*_a, **_kw):
        raise DatabaseUnavailable("nope", hint="check the console")

    monkeypatch.setattr("app.routers.meta.health", lambda: {"connected": False, "reason": "unreachable"})
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["database"]["connected"] is False


# --- error translation ------------------------------------------------------

def test_database_unavailable_becomes_a_503_envelope(client, monkeypatch):
    def boom(*_a, **_kw):
        raise DatabaseUnavailable("Could not reach the CognoDB instance.", hint="start it")

    monkeypatch.setattr("app.routers.projects.run_query", boom)
    res = client.get("/api/projects")
    assert res.status_code == 503
    body = res.json()["error"]
    assert body["kind"] == "database_unavailable"
    assert body["hint"] == "start it"


def test_bad_cypher_becomes_a_500_envelope_without_leaking_the_query(client, monkeypatch):
    def boom(*_a, **_kw):
        raise QueryFailed("MATCH (n) RETURN nope", code="Neo.ClientError.Statement.SyntaxError")

    monkeypatch.setattr("app.routers.projects.run_query", boom)
    res = client.get("/api/projects")
    assert res.status_code == 500
    assert "MATCH" not in res.text


# --- parameterisation -------------------------------------------------------

def test_user_input_travels_as_parameters_not_as_cypher(client, capture):
    calls, _ = capture
    hostile = "'; MATCH (n) DETACH DELETE n; //"
    client.get(f"/api/packages/search?q={hostile}")
    cypher, params = calls[-1]
    assert params["q"] == hostile
    assert "DETACH DELETE" not in cypher


def test_every_depth_variant_is_prebuilt_from_a_trusted_range():
    for d in range(Q.MIN_DEPTH, Q.MAX_DEPTH + 1):
        assert f"*0..{d}]" in Q.risk_paths(d) or f"*1..{d}]" in Q.risk_paths(d)
    assert Q.pick_depth(999) == Q.MAX_DEPTH
    assert Q.pick_depth(-4) == Q.MIN_DEPTH
    assert Q.pick_depth(None) == 4


def test_depth_outside_the_allowed_range_is_rejected_before_the_database(client, capture):
    calls, _ = capture
    assert client.get("/api/projects/x/risk-paths?depth=99").status_code == 422
    assert calls == []


def test_unknown_severity_is_rejected(client, capture):
    assert client.get("/api/projects/x/risk-paths?severity=SPICY").status_code == 422


def test_unknown_ecosystem_is_rejected(client, capture):
    assert client.get("/api/packages/crates/serde").status_code == 422


# --- shaping ----------------------------------------------------------------

def test_missing_project_is_a_404(client, capture):
    assert client.get("/api/projects/ghost").status_code == 404


def test_risk_paths_wraps_results_with_the_depth_actually_used(client, capture):
    calls, result = capture
    result.append({
        "vulnerability": "CVE-2021-23337", "severity": "HIGH", "cvss": 7.2,
        "summary": "…", "reference": "https://osv.dev/vulnerability/CVE-2021-23337",
        "vulnerable_package": "lodash", "vulnerable_version": "4.17.20",
        "hops": 1, "distinct_paths": 2, "entry_package": "jsonwebtoken",
        "entry_version": "8.5.1", "entry_scope": "runtime",
        "chain": ["jsonwebtoken@8.5.1", "lodash@4.17.20"],
    })
    body = client.get("/api/projects/ledger-api/risk-paths?depth=3").json()
    assert body == {"project": "ledger-api", "depth": 3, "count": 1, "results": result}
    _, params = calls[-1]
    assert params["project"] == "ledger-api"
    assert params["severities"] is None


def test_stats_survives_an_empty_graph(client, capture):
    _, result = capture
    result.append({"counts": []})
    body = client.get("/api/stats").json()
    assert body["seeded"] is False
    assert body["total_nodes"] == 0

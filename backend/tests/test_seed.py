"""Dataset integrity. These run with no database and no network."""

from __future__ import annotations

import pytest

from app.data.catalog import LICENSE_IDS, PACKAGES, PROJECTS, VULNERABILITIES
from scripts.seed import build, check_acyclic


@pytest.fixture(scope="module")
def ds():
    return build(extra=40)


def test_package_names_are_unique_across_ecosystems():
    names = [p["name"] for p in PACKAGES]
    assert len(names) == len(set(names))


def test_every_declared_licence_exists():
    for p in PACKAGES:
        assert p["license"] in LICENSE_IDS


def test_every_dependency_target_exists(ds):
    declared = {v["key"] for v in ds.versions}
    assert {d["to"] for d in ds.depends} <= declared
    assert {d["from"] for d in ds.depends} <= declared


def test_every_advisory_points_at_a_real_version(ds):
    declared = {v["key"] for v in ds.versions}
    assert {a["version"] for a in ds.affects} <= declared
    assert len({v["id"] for v in ds.vulns}) == len(VULNERABILITIES)


def test_every_project_dependency_exists(ds):
    declared = {v["key"] for v in ds.versions}
    assert {u["version"] for u in ds.uses} <= declared
    assert len(ds.projects) == len(PROJECTS)


def test_the_dependency_graph_is_acyclic(ds):
    check_acyclic(ds.depends)


def test_a_cycle_is_actually_detected():
    with pytest.raises(SystemExit):
        check_acyclic([{"from": "a", "to": "b"}, {"from": "b", "to": "a"}])


def test_exactly_one_latest_version_per_package(ds):
    latest = {}
    for v in ds.versions:
        latest.setdefault(v["package"], 0)
        latest[v["package"]] += 1 if v["is_latest"] else 0
    assert set(latest.values()) == {1}


def test_the_build_is_deterministic():
    a, b = build(extra=25), build(extra=25)
    assert [x["key"] for x in a.versions] == [x["key"] for x in b.versions]
    assert a.depends == b.depends


def test_the_control_project_is_pinned_to_latest_releases(ds):
    """atlas-console is the 'fully upgraded' control group — its lockfile must
    only reference latest releases, or the demo's contrast is meaningless."""
    latest = {v["key"] for v in ds.versions if v["is_latest"]}
    used = {u["version"] for u in ds.uses if u["project"] == "atlas-console"}
    assert used <= latest

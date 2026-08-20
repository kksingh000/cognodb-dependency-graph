#!/usr/bin/env python3
"""Load the dependency-risk graph into CognoDB.

    python -m scripts.seed              # wipe and load
    python -m scripts.seed --keep       # load without wiping
    python -m scripts.seed --dry-run    # build + validate the dataset, no DB
    python -m scripts.seed --extra 600  # size of the synthetic long tail

The curated core (real package names, real dependency relationships, real
advisory ids) comes from app/data/catalog.py. A deterministic synthetic long
tail is generated on top so the instance holds a few thousand nodes without
inventing thousands of fake CVEs.

Everything is written with UNWIND $rows batches and driver parameters. No value
is ever formatted into a Cypher string.
"""

from __future__ import annotations

import argparse
import os
import random
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
load_dotenv(Path(__file__).resolve().parents[2] / ".env")

from app import queries as Q  # noqa: E402
from app.data.catalog import (  # noqa: E402
    LICENSE_IDS,
    LICENSES,
    MAINTAINER_HANDLES,
    PACKAGES,
    PROJECTS,
    SINGLE_MAINTAINER_PACKAGES,
    VULNERABILITIES,
)
from app.db import close_driver, run_write  # noqa: E402

RNG_SEED = 20260820
BATCH = 500

ADJECTIVES = [
    "swift", "amber", "quiet", "north", "iron", "lucid", "hollow", "pale", "brisk",
    "solar", "tidal", "granite", "velvet", "onyx", "crisp", "murmur", "flint",
    "candid", "umber", "saffron", "cobalt", "ashen", "vivid", "stark", "lunar",
]
NOUNS = [
    "loom", "ledger", "anchor", "prism", "harbor", "beacon", "quarry", "lattice",
    "conduit", "shard", "spindle", "cinder", "atlas", "burrow", "signal", "trellis",
    "mantle", "vector", "cascade", "relay", "gasket", "ember", "helix", "furrow",
]
SUFFIX_NPM = ["-utils", "-core", "-parse", "-stream", "-kit", "-fmt", "-cache", "-schema", "", ""]
SUFFIX_PYPI = ["-py", "_utils", "-core", "-client", "-toolkit", "", "", "-io"]
CATEGORIES = ["utility", "http", "database", "build", "cli", "ai", "media", "security", "science"]


# ---------------------------------------------------------------------------
# Dataset assembly
# ---------------------------------------------------------------------------


class Dataset:
    def __init__(self) -> None:
        self.licenses = list(LICENSES)
        self.packages: list[dict] = []
        self.versions: list[dict] = []
        self.depends: list[dict] = []
        self.maintainers: list[dict] = []
        self.maintains: list[dict] = []
        self.vulns: list[dict] = []
        self.affects: list[dict] = []
        self.projects: list[dict] = []
        self.uses: list[dict] = []

    def summary(self) -> str:
        rels = (
            len(self.depends) + len(self.maintains) + len(self.affects)
            + len(self.uses) + len(self.versions) * 2
        )
        return (
            f"{len(self.packages)} packages, {len(self.versions)} versions, "
            f"{len(self.maintainers)} maintainers, {len(self.vulns)} advisories, "
            f"{len(self.projects)} projects, ~{rels} relationships"
        )


def key(ecosystem: str, name: str, version: str) -> str:
    return f"{ecosystem}:{name}@{version}"


def build(extra: int) -> Dataset:
    rng = random.Random(RNG_SEED)
    ds = Dataset()

    # name -> ecosystem, and name -> ordered version list
    eco_of: dict[str, str] = {}
    versions_of: dict[str, list[str]] = {}
    for p in PACKAGES:
        if p["name"] in eco_of:
            raise SystemExit(f"duplicate package name across ecosystems: {p['name']}")
        eco_of[p["name"]] = p["ecosystem"]
        versions_of[p["name"]] = [v for v, _ in p["versions"]]

    # --- curated packages + versions ---------------------------------------
    for p in PACKAGES:
        ds.packages.append({
            "ecosystem": p["ecosystem"], "name": p["name"], "description": p["description"],
            "repo": p["repo"], "weekly_downloads": p["weekly_downloads"], "category": p["category"],
        })
        last = len(p["versions"]) - 1
        for i, (v, published) in enumerate(p["versions"]):
            ds.versions.append({
                "key": key(p["ecosystem"], p["name"], v), "package": p["name"],
                "ecosystem": p["ecosystem"], "version": v, "published": published,
                "license": p["license"], "deprecated": i < last - 1, "is_latest": i == last,
            })

    # --- curated dependency edges ------------------------------------------
    # Authored deps belong to every non-latest release; the latest release is
    # rewired onto the latest release of each dependency.
    for p in PACKAGES:
        parsed = []
        for spec in p["deps"]:
            dep_name, dep_version = spec.rsplit("@", 1)
            if dep_name not in eco_of:
                raise SystemExit(f"{p['name']} depends on unknown package {dep_name}")
            if dep_version not in versions_of[dep_name]:
                raise SystemExit(f"{p['name']} depends on unknown version {spec}")
            parsed.append((dep_name, dep_version))

        last = len(p["versions"]) - 1
        for i, (v, _) in enumerate(p["versions"]):
            src = key(p["ecosystem"], p["name"], v)
            for dep_name, dep_version in parsed:
                resolved = versions_of[dep_name][-1] if i == last else dep_version
                ds.depends.append({
                    "from": src,
                    "to": key(eco_of[dep_name], dep_name, resolved),
                    "range": f"^{resolved}",
                    "scope": "runtime",
                })

    # --- synthetic long tail ------------------------------------------------
    tail: list[dict] = []
    used_names = set(eco_of)
    for i in range(extra):
        ecosystem = "npm" if i % 2 == 0 else "pypi"
        for _ in range(50):
            name = (
                f"{rng.choice(ADJECTIVES)}-{rng.choice(NOUNS)}"
                f"{rng.choice(SUFFIX_NPM if ecosystem == 'npm' else SUFFIX_PYPI)}"
            )
            if name not in used_names:
                break
        else:
            name = f"pkg-{i}"
        used_names.add(name)
        eco_of[name] = ecosystem

        major = rng.randint(0, 4)
        vs = [f"{major}.{rng.randint(0, 9)}.{rng.randint(0, 9)}",
              f"{major + 1}.{rng.randint(0, 6)}.{rng.randint(0, 9)}"]
        versions_of[name] = vs
        license_ = rng.choices(
            LICENSE_IDS,
            weights=[40, 25, 12, 6, 8, 3, 2, 2, 1, 1, 1, 2],
            k=1,
        )[0]
        base = date(2022, 1, 1) + timedelta(days=rng.randint(0, 500))
        entry = {
            "ecosystem": ecosystem, "name": name,
            "description": f"{rng.choice(['Helpers', 'Adapter', 'Toolkit', 'Bindings', 'Runtime'])} "
                           f"for {rng.choice(['streaming', 'config', 'retry', 'schema', 'caching', 'tracing'])} workloads",
            "repo": f"https://github.com/{name}/{name}",
            "weekly_downloads": int(rng.lognormvariate(10.5, 1.8)),
            "category": rng.choice(CATEGORIES),
            "license": license_,
            "versions": vs,
            "published": [base.isoformat(), (base + timedelta(days=rng.randint(60, 500))).isoformat()],
        }
        tail.append(entry)
        ds.packages.append({k2: entry[k2] for k2 in
                            ("ecosystem", "name", "description", "repo", "weekly_downloads", "category")})
        for j, v in enumerate(vs):
            ds.versions.append({
                "key": key(ecosystem, name, v), "package": name, "ecosystem": ecosystem,
                "version": v, "published": entry["published"][j], "license": license_,
                "deprecated": False, "is_latest": j == len(vs) - 1,
            })

    # Synthetic edges: each tail package depends on a few earlier packages
    # (curated core or earlier tail entries). Only-look-back keeps it acyclic.
    curated_names = [p["name"] for p in PACKAGES]
    pool: list[str] = list(curated_names)
    for entry in tail:
        name = entry["name"]
        same_eco = [n for n in pool if eco_of[n] == entry["ecosystem"]]
        if same_eco:
            fanout = min(len(same_eco), rng.choices([1, 2, 3, 4, 5, 7], weights=[18, 26, 24, 16, 10, 6])[0])
            picks = rng.sample(same_eco, fanout)
            for j, v in enumerate(entry["versions"]):
                src = key(entry["ecosystem"], name, v)
                for dep_name in picks:
                    dep_versions = versions_of[dep_name]
                    # older release pins an older dependency; newest tracks latest
                    resolved = dep_versions[-1] if j == len(entry["versions"]) - 1 else dep_versions[0]
                    ds.depends.append({
                        "from": src,
                        "to": key(eco_of[dep_name], dep_name, resolved),
                        "range": f"^{resolved}",
                        "scope": rng.choices(["runtime", "dev", "optional"], weights=[86, 10, 4])[0],
                    })
        pool.append(name)

    # --- maintainers --------------------------------------------------------
    handles = list(MAINTAINER_HANDLES)
    while len(handles) < 140:
        h = f"{rng.choice(ADJECTIVES)}{rng.randint(10, 999)}"
        if all(h != x[0] for x in handles):
            handles.append((h, f"{chr(rng.randint(65, 90))}. {rng.choice(NOUNS).title()}", rng.choice(
                ["IN", "US", "DE", "BR", "JP", "GB", "NG", "PL", "CA", "AU", "ZA", "ID"])))

    for username, display, region in handles:
        ds.maintainers.append({
            "username": username, "name": display, "region": region,
            "joined": (date(2013, 1, 1) + timedelta(days=rng.randint(0, 3800))).isoformat(),
            "sponsored": rng.random() < 0.22,
        })

    single = {(e, n) for e, n in SINGLE_MAINTAINER_PACKAGES}
    handle_names = [h[0] for h in handles]
    named_handles = [h[0] for h in MAINTAINER_HANDLES]   # the hand-written ones
    curated_set = {(p["ecosystem"], p["name"]) for p in PACKAGES}
    for p in ds.packages:
        pair = (p["ecosystem"], p["name"])
        if pair in single:
            count = 1
        else:
            count = rng.choices([1, 2, 3, 4, 6], weights=[30, 30, 22, 12, 6])[0]
        # Real-world packages get the hand-written handles so the bus-factor view
        # reads as people rather than as generated strings.
        source = named_handles if pair in curated_set else handle_names
        chosen = rng.sample(source, min(count, len(source)))
        for idx, username in enumerate(chosen):
            ds.maintains.append({
                "username": username, "ecosystem": p["ecosystem"], "package": p["name"],
                "role": "owner" if idx == 0 else "contributor",
                "since": (date(2015, 1, 1) + timedelta(days=rng.randint(0, 3200))).isoformat(),
            })

    # --- advisories ---------------------------------------------------------
    declared = {v["key"] for v in ds.versions}
    for c in VULNERABILITIES:
        ds.vulns.append({
            "id": c["id"], "summary": c["summary"], "severity": c["severity"],
            "cvss": c["cvss"], "published": c["published"], "cwe": c["cwe"],
            "reference": f"https://osv.dev/vulnerability/{c['id']}",
        })
        for spec in c["affects"]:
            name, version = spec.rsplit("@", 1)
            if name not in eco_of:
                raise SystemExit(f"{c['id']} affects unknown package {name}")
            vkey = key(eco_of[name], name, version)
            if vkey not in declared:
                raise SystemExit(f"{c['id']} affects undeclared version {spec}")
            ds.affects.append({"version": vkey, "vuln": c["id"], "fixed_in": c["fixed_in"]})

    # --- projects -----------------------------------------------------------
    for pr in PROJECTS:
        ds.projects.append({k2: pr[k2] for k2 in ("name", "description", "team", "kind", "stack")})
        for spec, declared_range, scope in pr["deps"]:
            name, version = spec.rsplit("@", 1)
            vkey = key(eco_of[name], name, version)
            if vkey not in declared:
                raise SystemExit(f"project {pr['name']} uses undeclared version {spec}")
            ds.uses.append({
                "project": pr["name"], "version": vkey,
                "declared": declared_range, "scope": scope,
            })

    # --- integrity check ----------------------------------------------------
    missing = {d["to"] for d in ds.depends} - declared
    if missing:
        raise SystemExit(f"dangling dependency targets: {sorted(missing)[:5]}")
    check_acyclic(ds.depends)
    return ds


def check_acyclic(edges: list[dict]) -> None:
    """A dependency graph with a cycle makes every traversal query lie."""
    adj: dict[str, list[str]] = defaultdict(list)
    for e in edges:
        adj[e["from"]].append(e["to"])
    WHITE, GREY, BLACK = 0, 1, 2
    colour: dict[str, int] = defaultdict(int)
    for start in list(adj):
        if colour[start] != WHITE:
            continue
        stack = [(start, iter(adj[start]))]
        colour[start] = GREY
        while stack:
            node, it = stack[-1]
            nxt = next(it, None)
            if nxt is None:
                colour[node] = BLACK
                stack.pop()
                continue
            if colour[nxt] == GREY:
                raise SystemExit(f"dependency cycle detected via {node} -> {nxt}")
            if colour[nxt] == WHITE:
                colour[nxt] = GREY
                stack.append((nxt, iter(adj[nxt])))


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------


def chunks(rows: list[dict], size: int = BATCH):
    for i in range(0, len(rows), size):
        yield rows[i:i + size]


def load_batched(label: str, cypher: str, rows: list[dict]) -> None:
    total = 0
    for batch in chunks(rows):
        run_write(cypher, {"rows": batch})
        total += len(batch)
        print(f"  {label}: {total}/{len(rows)}", end="\r", flush=True)
    print(f"  {label}: {total}/{len(rows)}   ")


def wipe() -> None:
    print("  wiping existing graph...")
    while True:
        out = run_write(Q.WIPE_BATCH, {"batch": 2000})
        deleted = out["records"][0]["deleted"] if out["records"] else 0
        if not deleted:
            break


def apply_schema() -> None:
    for stmt in Q.CONSTRAINTS + Q.INDEXES:
        run_write(stmt)
    print(f"  schema: {len(Q.CONSTRAINTS)} constraints, {len(Q.INDEXES)} indexes")


def main() -> int:
    ap = argparse.ArgumentParser(description="Seed the CognoDB dependency-risk graph.")
    ap.add_argument("--keep", action="store_true", help="do not wipe existing data first")
    ap.add_argument("--dry-run", action="store_true", help="build and validate only, no database")
    ap.add_argument("--extra", type=int, default=420, help="synthetic long-tail package count")
    args = ap.parse_args()

    print("Building dataset...")
    ds = build(args.extra)
    print(f"  {ds.summary()}")

    if args.dry_run:
        print("Dry run: dataset is internally consistent and acyclic. Nothing written.")
        return 0

    if not os.getenv("COGNODB_URI"):
        print("\nCOGNODB_URI is not set. Copy .env.example to .env and fill in your\n"
              "CognoDB connection details, then run this again.", file=sys.stderr)
        return 2

    print(f"Loading into {os.getenv('COGNODB_URI')} ...")
    try:
        apply_schema()
        if not args.keep:
            wipe()
        load_batched("licenses", Q.LOAD_LICENSES, ds.licenses)
        load_batched("maintainers", Q.LOAD_MAINTAINERS, ds.maintainers)
        load_batched("packages", Q.LOAD_PACKAGES, ds.packages)
        load_batched("versions", Q.LOAD_VERSIONS, ds.versions)
        load_batched("maintains", Q.LOAD_MAINTAINS, ds.maintains)
        load_batched("depends_on", Q.LOAD_DEPENDS, ds.depends)
        load_batched("advisories", Q.LOAD_VULNS, ds.vulns)
        load_batched("affected_by", Q.LOAD_AFFECTS, ds.affects)
        load_batched("projects", Q.LOAD_PROJECTS, ds.projects)
        load_batched("uses", Q.LOAD_USES, ds.uses)
    finally:
        close_driver()

    print("\nDone. Try: MATCH (p:Project {name:'ledger-api'})-[:USES]->(v) RETURN v.package")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

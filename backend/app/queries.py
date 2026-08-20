"""Every Cypher statement in the application lives here.

Two rules this module enforces:

1. **No string-concatenated Cypher.** All runtime values reach the database as
   driver parameters ($name, $limit, ...).
2. **The one thing Cypher cannot parameterise** is the upper bound of a
   variable-length pattern (`[:DEPENDS_ON*1..4]`). Rather than interpolating a
   request value into a query string, the handful of depth-bounded statements
   are pre-rendered at import time from a fixed, trusted range of integers
   (see `_by_depth`). A request can only *select* one of those pre-built
   statements; it can never contribute characters to one.
"""

from __future__ import annotations

MIN_DEPTH = 1
MAX_DEPTH = 6


def _by_depth(template: str) -> dict[int, str]:
    """Pre-render a template for each allowed depth, at import time."""
    return {d: template.replace("{{DEPTH}}", str(d)) for d in range(MIN_DEPTH, MAX_DEPTH + 1)}


def pick_depth(requested: int | None, default: int = 4) -> int:
    if requested is None:
        return default
    return max(MIN_DEPTH, min(MAX_DEPTH, int(requested)))


# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------

CONSTRAINTS = [
    "CREATE CONSTRAINT package_key IF NOT EXISTS FOR (p:Package) REQUIRE (p.ecosystem, p.name) IS UNIQUE",
    "CREATE CONSTRAINT version_key IF NOT EXISTS FOR (v:Version) REQUIRE v.key IS UNIQUE",
    "CREATE CONSTRAINT maintainer_key IF NOT EXISTS FOR (m:Maintainer) REQUIRE m.username IS UNIQUE",
    "CREATE CONSTRAINT vuln_key IF NOT EXISTS FOR (c:Vulnerability) REQUIRE c.id IS UNIQUE",
    "CREATE CONSTRAINT license_key IF NOT EXISTS FOR (l:License) REQUIRE l.spdx IS UNIQUE",
    "CREATE CONSTRAINT project_key IF NOT EXISTS FOR (p:Project) REQUIRE p.name IS UNIQUE",
]

INDEXES = [
    "CREATE INDEX package_name IF NOT EXISTS FOR (p:Package) ON (p.name)",
    "CREATE INDEX version_package IF NOT EXISTS FOR (v:Version) ON (v.package)",
    "CREATE INDEX vuln_severity IF NOT EXISTS FOR (c:Vulnerability) ON (c.severity)",
]

# Deleting in bounded batches keeps a 256 MB free-tier instance from running the
# whole DETACH DELETE inside one transaction's heap.
WIPE_BATCH = "MATCH (n) WITH n LIMIT $batch DETACH DELETE n RETURN count(n) AS deleted"


# ---------------------------------------------------------------------------
# Loading (all batched via UNWIND $rows)
# ---------------------------------------------------------------------------

LOAD_LICENSES = """
UNWIND $rows AS row
MERGE (l:License {spdx: row.spdx})
SET l.name = row.name, l.category = row.category, l.osi_approved = row.osi_approved
"""

LOAD_MAINTAINERS = """
UNWIND $rows AS row
MERGE (m:Maintainer {username: row.username})
SET m.name = row.name, m.region = row.region, m.joined = row.joined, m.sponsored = row.sponsored
"""

LOAD_PACKAGES = """
UNWIND $rows AS row
MERGE (p:Package {ecosystem: row.ecosystem, name: row.name})
SET p.description = row.description,
    p.repo = row.repo,
    p.weekly_downloads = row.weekly_downloads,
    p.category = row.category
"""

LOAD_VERSIONS = """
UNWIND $rows AS row
MATCH (p:Package {ecosystem: row.ecosystem, name: row.package})
MERGE (v:Version {key: row.key})
SET v.version = row.version,
    v.package = row.package,
    v.ecosystem = row.ecosystem,
    v.published = date(row.published),
    v.deprecated = row.deprecated,
    v.is_latest = row.is_latest
MERGE (p)-[:HAS_VERSION]->(v)
WITH v, row
MATCH (l:License {spdx: row.license})
MERGE (v)-[:LICENSED_UNDER]->(l)
"""

LOAD_MAINTAINS = """
UNWIND $rows AS row
MATCH (m:Maintainer {username: row.username})
MATCH (p:Package {ecosystem: row.ecosystem, name: row.package})
MERGE (m)-[r:MAINTAINS]->(p)
SET r.role = row.role, r.since = date(row.since)
"""

LOAD_DEPENDS = """
UNWIND $rows AS row
MATCH (a:Version {key: row.from})
MATCH (b:Version {key: row.to})
MERGE (a)-[r:DEPENDS_ON]->(b)
SET r.range = row.range, r.scope = row.scope
"""

LOAD_VULNS = """
UNWIND $rows AS row
MERGE (c:Vulnerability {id: row.id})
SET c.summary = row.summary,
    c.severity = row.severity,
    c.cvss = row.cvss,
    c.published = date(row.published),
    c.cwe = row.cwe,
    c.reference = row.reference
"""

LOAD_AFFECTS = """
UNWIND $rows AS row
MATCH (v:Version {key: row.version})
MATCH (c:Vulnerability {id: row.vuln})
MERGE (v)-[r:AFFECTED_BY]->(c)
SET r.fixed_in = row.fixed_in
"""

LOAD_PROJECTS = """
UNWIND $rows AS row
MERGE (p:Project {name: row.name})
SET p.description = row.description, p.team = row.team, p.kind = row.kind, p.stack = row.stack
"""

LOAD_USES = """
UNWIND $rows AS row
MATCH (p:Project {name: row.project})
MATCH (v:Version {key: row.version})
MERGE (p)-[r:USES]->(v)
SET r.declared = row.declared, r.scope = row.scope
"""


# ---------------------------------------------------------------------------
# Read queries
# ---------------------------------------------------------------------------

# Counting per label/type in one pass survives an empty database (a chained
# MATCH-per-label would collapse to zero rows if any single label were missing).
NODE_COUNTS = """
MATCH (n)
UNWIND labels(n) AS label
WITH label, count(*) AS c
RETURN collect({label: label, count: c}) AS counts
"""

REL_COUNTS = """
MATCH ()-[r]->()
WITH type(r) AS rel, count(*) AS c
RETURN collect({type: rel, count: c}) AS counts
"""

LIST_PROJECTS = """
MATCH (p:Project)
OPTIONAL MATCH (p)-[:USES]->(v:Version)
RETURN p.name AS name,
       p.description AS description,
       p.team AS team,
       p.kind AS kind,
       p.stack AS stack,
       count(DISTINCT v) AS direct_dependencies
ORDER BY name
"""

SEARCH_PACKAGES = """
MATCH (p:Package)
WHERE toLower(p.name) CONTAINS toLower($q)
   OR toLower(coalesce(p.description, '')) CONTAINS toLower($q)
OPTIONAL MATCH (p)-[:HAS_VERSION]->(v:Version)-[:AFFECTED_BY]->(c:Vulnerability)
RETURN p.name AS name,
       p.ecosystem AS ecosystem,
       p.description AS description,
       p.weekly_downloads AS weekly_downloads,
       p.category AS category,
       count(DISTINCT c) AS vulnerability_count
ORDER BY vulnerability_count DESC, p.weekly_downloads DESC
LIMIT $limit
"""

PACKAGE_DETAIL = """
MATCH (p:Package {ecosystem: $ecosystem, name: $name})
OPTIONAL MATCH (p)-[:HAS_VERSION]->(v:Version)
OPTIONAL MATCH (v)-[:LICENSED_UNDER]->(l:License)
OPTIONAL MATCH (v)-[:AFFECTED_BY]->(c:Vulnerability)
WITH p,
     collect(DISTINCT {
        key: v.key, version: v.version, published: toString(v.published),
        deprecated: v.deprecated, is_latest: v.is_latest, license: l.spdx
     }) AS versions,
     collect(DISTINCT CASE WHEN c IS NULL THEN NULL ELSE {
        id: c.id, severity: c.severity, cvss: c.cvss, summary: c.summary
     } END) AS vulns
OPTIONAL MATCH (m:Maintainer)-[r:MAINTAINS]->(p)
RETURN p.name AS name,
       p.ecosystem AS ecosystem,
       p.description AS description,
       p.repo AS repo,
       p.category AS category,
       p.weekly_downloads AS weekly_downloads,
       versions,
       [x IN vulns WHERE x IS NOT NULL] AS vulnerabilities,
       collect(DISTINCT {username: m.username, name: m.name, role: r.role, region: m.region}) AS maintainers
"""


# --- Q1: multi-hop vulnerability paths --------------------------------------
# The headline query. Walks the resolved dependency tree of a project up to N
# hops and returns the *exact chain* that reaches a vulnerable version.
PROJECT_RISK_PATHS = _by_depth("""
MATCH (proj:Project {name: $project})-[u:USES]->(root:Version)
MATCH path = (root)-[deps:DEPENDS_ON*0..{{DEPTH}}]->(dep:Version)-[a:AFFECTED_BY]->(vuln:Vulnerability)
WHERE all(d IN deps WHERE d.scope <> 'optional')
  AND ($severities IS NULL OR vuln.severity IN $severities)
WITH vuln, dep, root, u, path, length(path) - 1 AS hops
ORDER BY hops ASC
WITH vuln, dep, collect({
        hops: hops,
        entry: root.package,
        entry_version: root.version,
        scope: u.scope,
        chain: [n IN nodes(path)[..-1] | n.package + '@' + n.version]
     })[0] AS shortest,
     min(hops) AS min_hops,
     count(*) AS path_count
RETURN vuln.id AS vulnerability,
       vuln.severity AS severity,
       vuln.cvss AS cvss,
       vuln.summary AS summary,
       vuln.reference AS reference,
       dep.package AS vulnerable_package,
       dep.version AS vulnerable_version,
       min_hops AS hops,
       path_count AS distinct_paths,
       shortest.entry AS entry_package,
       shortest.entry_version AS entry_version,
       shortest.scope AS entry_scope,
       shortest.chain AS chain
ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
         hops ASC
LIMIT $limit
""")


PROJECT_SUMMARY = _by_depth("""
MATCH (proj:Project {name: $project})
OPTIONAL MATCH (proj)-[:USES]->(direct:Version)
WITH proj, count(DISTINCT direct) AS direct_count
OPTIONAL MATCH (proj)-[:USES]->(:Version)-[deps:DEPENDS_ON*1..{{DEPTH}}]->(t:Version)
WHERE all(d IN deps WHERE d.scope <> 'optional')
WITH proj, direct_count, count(DISTINCT t) AS transitive_count
OPTIONAL MATCH (proj)-[:USES]->(r:Version)-[deps2:DEPENDS_ON*0..{{DEPTH}}]->(av:Version)-[:AFFECTED_BY]->(c:Vulnerability)
WHERE all(d IN deps2 WHERE d.scope <> 'optional')
RETURN proj.name AS name,
       proj.description AS description,
       proj.team AS team,
       proj.stack AS stack,
       direct_count AS direct_dependencies,
       transitive_count AS transitive_dependencies,
       count(DISTINCT c) AS vulnerabilities,
       count(DISTINCT CASE WHEN c.severity = 'CRITICAL' THEN c END) AS critical,
       count(DISTINCT CASE WHEN c.severity = 'HIGH' THEN c END) AS high,
       count(DISTINCT CASE WHEN c.severity = 'MEDIUM' THEN c END) AS medium,
       count(DISTINCT CASE WHEN c.severity = 'LOW' THEN c END) AS low
""")


# --- Q2: reverse traversal / blast radius -----------------------------------
# "If this package is yanked or compromised tonight, what breaks?"
BLAST_RADIUS = _by_depth("""
MATCH (p:Package {ecosystem: $ecosystem, name: $name})-[:HAS_VERSION]->(target:Version)
MATCH path = (dependent:Version)-[deps:DEPENDS_ON*1..{{DEPTH}}]->(target)
WHERE all(d IN deps WHERE d.scope <> 'optional')
WITH dependent, min(length(path)) AS distance
MATCH (owner:Package)-[:HAS_VERSION]->(dependent)
WITH owner, min(distance) AS distance
OPTIONAL MATCH (proj:Project)-[:USES]->(:Version)<-[:HAS_VERSION]-(owner)
RETURN owner.name AS package,
       owner.ecosystem AS ecosystem,
       owner.weekly_downloads AS weekly_downloads,
       distance AS hops,
       collect(DISTINCT proj.name) AS direct_projects
ORDER BY hops ASC, weekly_downloads DESC
LIMIT $limit
""")

BLAST_RADIUS_PROJECTS = _by_depth("""
MATCH (p:Package {ecosystem: $ecosystem, name: $name})-[:HAS_VERSION]->(target:Version)
MATCH path = (proj:Project)-[:USES]->(:Version)-[deps:DEPENDS_ON*0..{{DEPTH}}]->(target)
WHERE all(d IN deps WHERE d.scope <> 'optional')
RETURN proj.name AS project,
       proj.team AS team,
       min(length(path)) - 1 AS hops
ORDER BY hops ASC, project ASC
""")


# --- Q3: bus factor / maintainer choke points -------------------------------
# Packages with exactly one maintainer that a large part of the graph depends on.
BUS_FACTOR = _by_depth("""
MATCH (m:Maintainer)-[:MAINTAINS]->(p:Package)
WITH p, collect(m) AS maintainers
WHERE size(maintainers) <= $max_maintainers
MATCH (p)-[:HAS_VERSION]->(v:Version)
OPTIONAL MATCH (dependent:Version)-[deps:DEPENDS_ON*1..{{DEPTH}}]->(v)
WHERE all(d IN deps WHERE d.scope <> 'optional')
WITH p, maintainers, count(DISTINCT dependent) AS reachable_versions
OPTIONAL MATCH (proj:Project)-[:USES]->(:Version)-[deps2:DEPENDS_ON*0..{{DEPTH}}]->(:Version)<-[:HAS_VERSION]-(p)
WHERE all(d IN deps2 WHERE d.scope <> 'optional')
WITH p, maintainers, reachable_versions, count(DISTINCT proj) AS projects_at_risk
WHERE projects_at_risk > 0
RETURN p.name AS package,
       p.ecosystem AS ecosystem,
       p.weekly_downloads AS weekly_downloads,
       size(maintainers) AS maintainer_count,
       [m IN maintainers | {username: m.username, name: m.name, region: m.region, sponsored: m.sponsored}] AS maintainers,
       reachable_versions AS dependent_versions,
       projects_at_risk,
       projects_at_risk * 1000 + reachable_versions AS risk_score
ORDER BY risk_score DESC
LIMIT $limit
""")


# --- Q4: license contamination ----------------------------------------------
# A permissively-licensed project pulling in a copyleft dependency four levels
# deep is the classic "we shipped it and nobody noticed" problem.
LICENSE_EXPOSURE = _by_depth("""
MATCH (proj:Project {name: $project})-[:USES]->(root:Version)
MATCH path = (root)-[deps:DEPENDS_ON*0..{{DEPTH}}]->(dep:Version)-[:LICENSED_UNDER]->(l:License)
WHERE all(d IN deps WHERE d.scope = 'runtime')
  AND l.category IN $categories
WITH l, dep, min(length(path) - 1) AS hops,
     collect([n IN nodes(path)[..-1] | n.package + '@' + n.version])[0] AS chain
RETURN l.spdx AS license,
       l.name AS license_name,
       l.category AS category,
       dep.package AS package,
       dep.version AS version,
       hops,
       chain
ORDER BY CASE category
            WHEN 'network-copyleft' THEN 0
            WHEN 'strong-copyleft' THEN 1
            WHEN 'weak-copyleft' THEN 2
            ELSE 3 END,
         hops ASC
LIMIT $limit
""")


# --- Q5: shortest path between two packages ---------------------------------
SHORTEST_DEP_PATH = """
MATCH (a:Package {ecosystem: $from_ecosystem, name: $from_name})-[:HAS_VERSION]->(av:Version)
MATCH (b:Package {ecosystem: $to_ecosystem, name: $to_name})-[:HAS_VERSION]->(bv:Version)
MATCH path = shortestPath((av)-[:DEPENDS_ON*1..8]->(bv))
RETURN [n IN nodes(path) | {package: n.package, version: n.version, ecosystem: n.ecosystem}] AS nodes,
       [r IN relationships(path) | {range: r.range, scope: r.scope}] AS edges,
       length(path) AS hops
ORDER BY hops ASC
LIMIT 1
"""


# --- Q6: maintainer collaboration network -----------------------------------
# Two hops through shared packages: who would you actually be able to reach?
MAINTAINER_NETWORK = """
MATCH (m:Maintainer {username: $username})-[:MAINTAINS]->(shared:Package)<-[:MAINTAINS]-(peer:Maintainer)
WHERE peer.username <> m.username
WITH m, peer, collect(DISTINCT shared.name) AS shared_packages
RETURN peer.username AS username,
       peer.name AS name,
       peer.region AS region,
       peer.sponsored AS sponsored,
       shared_packages,
       size(shared_packages) AS shared_count
ORDER BY shared_count DESC, username ASC
LIMIT $limit
"""


# --- Q7: graph explorer neighbourhood ---------------------------------------
# Collect the node set first, then the edges *induced* on that set. Doing it in
# two stages (rather than unwinding path relationships) keeps the result stable
# when a package has no dependents, no dependencies, or neither.
PACKAGE_NEIGHBOURHOOD = _by_depth("""
MATCH (p:Package {ecosystem: $ecosystem, name: $name})-[:HAS_VERSION]->(root:Version)
WHERE root.is_latest = true
WITH root LIMIT 1
OPTIONAL MATCH (root)-[:DEPENDS_ON*1..{{DEPTH}}]->(down:Version)
WITH root, collect(DISTINCT down) AS downs
OPTIONAL MATCH (up:Version)-[:DEPENDS_ON*1..{{DEPTH}}]->(root)
WITH root, downs, collect(DISTINCT up) AS ups
WITH root, downs + ups + [root] AS raw
UNWIND raw AS candidate
WITH root, collect(DISTINCT candidate) AS ns
UNWIND ns AS a
OPTIONAL MATCH (a)-[r:DEPENDS_ON]->(b:Version)
WHERE b IN ns
WITH root, ns, collect(DISTINCT {source: a.key, target: b.key, scope: r.scope, range: r.range}) AS raw_links
UNWIND ns AS n
OPTIONAL MATCH (n)-[:LICENSED_UNDER]->(l:License)
OPTIONAL MATCH (n)-[:AFFECTED_BY]->(c:Vulnerability)
WITH root, raw_links, n, l, count(c) AS vuln_count, max(c.cvss) AS max_cvss
WITH raw_links, collect({
        id: n.key,
        package: n.package,
        version: n.version,
        ecosystem: n.ecosystem,
        license: l.spdx,
        license_category: l.category,
        vulnerabilities: vuln_count,
        max_cvss: max_cvss,
        root: n.key = root.key
     }) AS nodes
RETURN nodes, [x IN raw_links WHERE x.target IS NOT NULL] AS links
""")


VULNERABILITY_LIST = """
MATCH (c:Vulnerability)
OPTIONAL MATCH (v:Version)-[:AFFECTED_BY]->(c)
OPTIONAL MATCH (proj:Project)-[:USES]->(:Version)-[deps:DEPENDS_ON*0..4]->(v)
WHERE all(d IN deps WHERE d.scope <> 'optional')
RETURN c.id AS id,
       c.severity AS severity,
       c.cvss AS cvss,
       c.summary AS summary,
       c.cwe AS cwe,
       toString(c.published) AS published,
       c.reference AS reference,
       collect(DISTINCT v.package) AS affected_packages,
       count(DISTINCT proj) AS exposed_projects
ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
         cvss DESC
LIMIT $limit
"""


def risk_paths(depth: int) -> str:
    return PROJECT_RISK_PATHS[depth]


def project_summary(depth: int) -> str:
    return PROJECT_SUMMARY[depth]


def blast_radius(depth: int) -> str:
    return BLAST_RADIUS[depth]


def blast_radius_projects(depth: int) -> str:
    return BLAST_RADIUS_PROJECTS[depth]


def bus_factor(depth: int) -> str:
    return BUS_FACTOR[depth]


def license_exposure(depth: int) -> str:
    return LICENSE_EXPOSURE[depth]


def neighbourhood(depth: int) -> str:
    return PACKAGE_NEIGHBOURHOOD[depth]

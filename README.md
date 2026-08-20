# DepGraph — a dependency risk graph on CognoDB

**What breaks if this package disappears tonight?**

DepGraph is a small, complete web application over a graph of the npm and PyPI
dependency ecosystems: packages, their releases, who maintains them, what they
depend on, what they are licensed under, and which published advisories affect
them. On top of that sits a portfolio of eight applications with real lockfiles.

Every screen answers a question about *paths*, not rows:

- Which advisory is reachable from `insight-ml`'s lockfile, and through exactly
  which chain of four packages?
- If `minimatch` is yanked, which of our applications break, and how far away
  are they?
- Which single-maintainer packages are we standing on without knowing it?
- Is anything GPL reaching production through a fourth-level runtime dependency?

Built for the Wexa AI take-home. **CognoDB** is the data layer, reached over
Bolt with the official Neo4j Python driver.

| | |
|---|---|
| **Live demo** | _add your deployed URL here_ |
| **Screen recording** | _add your recording link here_ |
| **Stack** | FastAPI + `neo4j` driver · React 18 + Vite + Tailwind · CognoDB (openCypher / Bolt 5.x) |

![Portfolio overview](docs/overview.png)

---

## Contents

1. [Why a graph database?](#why-a-graph-database)
2. [The data model](#the-data-model)
3. [The queries that matter](#the-queries-that-matter)
4. [Running it](#running-it)
5. [Project structure](#project-structure)
6. [Engineering notes](#engineering-notes)
7. [About the dataset](#about-the-dataset)
8. [Deployment](#deployment)

---

## Why a graph database?

A dependency ecosystem is not a table with a foreign key. It is a directed
acyclic graph whose *edges are the data*, and almost every question worth asking
is a question about reachability.

### The query that decides it

> Which published advisories can `insight-ml` reach, through what chain, and how
> many hops away is each one?

**In Cypher** it is the pattern itself:

```cypher
MATCH (proj:Project {name: $project})-[:USES]->(root:Version)
MATCH path = (root)-[deps:DEPENDS_ON*0..4]->(dep:Version)-[:AFFECTED_BY]->(vuln:Vulnerability)
WHERE all(d IN deps WHERE d.scope <> 'optional')
RETURN vuln.id, dep.package, length(path) - 1 AS hops,
       [n IN nodes(path)[..-1] | n.package + '@' + n.version] AS chain
```

Note what that returns: not just *whether* a flaw is reachable, but the actual
chain — `chromadb@0.4.24 → tokenizers@0.15.2 → huggingface-hub@0.20.3 →
requests@2.28.2 → urllib3@1.26.15`. That chain is what a developer needs to fix
the problem, because it tells them which *direct* dependency to bump.

**In SQL**, the same question needs a recursive CTE, a manually maintained
visited-set to survive diamonds in the graph, an array accumulator to
reconstruct the path, and a `LEFT JOIN` per hop for the properties:

```sql
WITH RECURSIVE reachable AS (
  SELECT u.version_id, 0 AS hops,
         ARRAY[u.version_id] AS path
  FROM project_uses u
  WHERE u.project = 'insight-ml'
  UNION ALL
  SELECT d.to_version, r.hops + 1,
         r.path || d.to_version
  FROM reachable r
  JOIN dependency d ON d.from_version = r.version_id
  WHERE r.hops < 4
    AND d.scope <> 'optional'
    AND NOT d.to_version = ANY(r.path)   -- cycle / re-visit guard, by hand
)
SELECT ...
FROM reachable r
JOIN version_advisory va ON va.version_id = r.version_id
JOIN advisory a ON a.id = va.advisory_id
...
```

That works. But three things are now true that were not true before:

1. **Depth is baked into the query text.** Changing 4 hops to 6 means editing
   SQL. In Cypher it is one bounded pattern.
2. **The path is a hand-rolled array.** Every property you want along the path —
   the declared version range, whether an edge was a dev dependency — has to be
   accumulated into that array manually, or re-joined afterwards.
3. **Reversing the direction is a second query.** "What depends on `minimatch`"
   needs its own recursive CTE walking `to_version → from_version`. In Cypher it
   is the same pattern with the arrow turned around.

### It is not only about traversal

Three more things in this app come almost free in a graph and are genuinely
awkward relationally:

- **Bus factor** (`/api/analysis/bus-factor`) combines a degree count on the
  `MAINTAINS` edge with a transitive reachability count on the `DEPENDS_ON`
  edge, in one statement. In SQL that is an aggregate over one table joined
  against the result of a recursive CTE over another.
- **Shortest path** between two packages is `shortestPath((a)-[:DEPENDS_ON*1..8]->(b))`.
  In SQL it is a breadth-first search you write yourself.
- **License contamination** is the same traversal as the advisory query with a
  different terminal node type. Adding a new terminal — "which packages reach a
  maintainer in a sanctioned region?" — costs one query, not one schema change.

### The honest counter-argument

If the only question were "list this project's direct dependencies", Postgres
would win on every axis: familiarity, tooling, transactional guarantees. The
graph earns its place here specifically because the interesting questions start
at hop two and because the *shape* of the answer is a path.

---

## The data model

Six node labels, six relationship types.

```mermaid
graph LR
  M["<b>Maintainer</b><br/>username · name<br/>region · sponsored"]
  P["<b>Package</b><br/>ecosystem · name<br/>weekly_downloads"]
  V["<b>Version</b><br/>key · version<br/>published · is_latest"]
  L["<b>License</b><br/>spdx · category"]
  C["<b>Vulnerability</b><br/>id · severity<br/>cvss · cwe"]
  PR["<b>Project</b><br/>name · team<br/>kind · stack"]

  M -->|"MAINTAINS<br/>role, since"| P
  P -->|HAS_VERSION| V
  V -->|"DEPENDS_ON<br/>range, scope"| V
  V -->|"AFFECTED_BY<br/>fixed_in"| C
  V -->|LICENSED_UNDER| L
  PR -->|"USES<br/>declared, scope"| V
```

### The one modelling decision that matters

**`DEPENDS_ON` connects `Version` to `Version`, not `Package` to `Package`.**

It would be simpler to draw the edge between packages, and it would also be
useless. `express@4.18.2` and `express@4.21.1` do not have the same dependency
set — the whole point of the application is that upgrading changes which
advisories you can reach. Anchoring the edge at the version is what makes
`atlas-console` (pinned to latest everything) come out visibly cleaner than
`atlas-checkout` (pinned to 2022 releases) while both "depend on React".

The same logic puts `AFFECTED_BY` and `LICENSED_UNDER` on `Version`: a flaw
affects releases, not projects, and packages relicense between releases.

### Other choices

| Decision | Reason |
|---|---|
| `scope` (`runtime` / `dev` / `optional`) on the `DEPENDS_ON` edge | A build-time-only ReDoS is not a production incident. Queries filter on the edge property mid-traversal — `all(d IN deps WHERE d.scope = 'runtime')` — which is exactly the filter a relational schema cannot apply *during* recursion without threading it through the CTE. |
| `License.category` rather than raw SPDX matching | `permissive` / `weak-copyleft` / `strong-copyleft` / `network-copyleft` is what the question is actually about, and it keeps the query readable. |
| Composite key `(ecosystem, name)` on `Package` | `requests` exists on PyPI and (as a different thing) on npm. |
| `Version.key` = `"npm:lodash@4.17.20"` | One unique constraint, one index, and dependency edges can be created by key without a two-property lookup. |
| Graph is asserted acyclic at seed time | Every traversal query assumes it. `scripts/seed.py` runs an iterative DFS colouring pass and refuses to load a cyclic dataset. |

**Scale**: 545 packages · 1,103 versions · 140 maintainers · 53 advisories ·
8 applications · ~6,400 relationships. Comfortably inside the free c0 tier
(0.5 vCPU, 256 MB, 1 GB disk).

---

## The queries that matter

All Cypher lives in [`backend/app/queries.py`](backend/app/queries.py). Every
runtime value is a driver parameter.

### 1 · Multi-hop advisory reachability — the headline

`GET /api/projects/{name}/risk-paths?depth=4&severity=HIGH`

```cypher
MATCH (proj:Project {name: $project})-[u:USES]->(root:Version)
MATCH path = (root)-[deps:DEPENDS_ON*0..4]->(dep:Version)-[a:AFFECTED_BY]->(vuln:Vulnerability)
WHERE all(d IN deps WHERE d.scope <> 'optional')
  AND ($severities IS NULL OR vuln.severity IN $severities)
WITH vuln, dep, root, u, path, length(path) - 1 AS hops
ORDER BY hops ASC
WITH vuln, dep,
     collect({hops: hops, entry: root.package, scope: u.scope,
              chain: [n IN nodes(path)[..-1] | n.package + '@' + n.version]})[0] AS shortest,
     min(hops) AS min_hops, count(*) AS path_count
RETURN vuln.id, vuln.severity, dep.package, min_hops AS hops,
       path_count AS distinct_paths, shortest.entry AS entry_package, shortest.chain AS chain
ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, hops
LIMIT $limit
```

*Why it is written this way*: a package can be reachable through several chains
(diamond dependencies are the norm). Ordering by hops and taking `collect(...)[0]`
picks the **shortest** chain per advisory while `count(*)` still reports how many
distinct routes exist — so the UI can say "4 paths, shortest is 2 hops" without a
second round trip. `nodes(path)[..-1]` drops the terminal `Vulnerability` node,
which is not a package and has no `.version`.

**Result on the seeded data** — `insight-ml`, depth 4:

```
4 hops   MEDIUM   CVE-2023-45803  langchain@0.1.9 → langchain-core@0.1.23 → langsmith@0.1.17 → requests@2.28.2 → urllib3@1.26.15
3 hops   MEDIUM   CVE-2023-32681  langchain@0.1.9 → langchain-core@0.1.23 → langsmith@0.1.17 → requests@2.28.2
2 hops   HIGH     CVE-2024-24762  fastapi@0.100.1 → starlette@0.27.0 → python-multipart@0.0.6
1 hop    CRITICAL CVE-2020-14343  langchain@0.1.9 → pyyaml@5.3.1
```

Nobody put `urllib3` in that lockfile. It arrived four levels down, and the
chain is the only reason a developer knows the fix is "bump `langchain`".

![Project detail](docs/project.png)

### 2 · Blast radius — the same edge, walked backwards

`GET /api/packages/{ecosystem}/{name}/blast-radius?depth=4`

```cypher
MATCH (p:Package {ecosystem: $ecosystem, name: $name})-[:HAS_VERSION]->(target:Version)
MATCH path = (dependent:Version)-[deps:DEPENDS_ON*1..4]->(target)
WHERE all(d IN deps WHERE d.scope <> 'optional')
WITH dependent, min(length(path)) AS distance
MATCH (owner:Package)-[:HAS_VERSION]->(dependent)
WITH owner, min(distance) AS distance
OPTIONAL MATCH (proj:Project)-[:USES]->(:Version)<-[:HAS_VERSION]-(owner)
RETURN owner.name AS package, distance AS hops, collect(DISTINCT proj.name) AS direct_projects
ORDER BY hops ASC
```

Note the arrow direction is the *only* difference from a downstream walk. This
is the incident-response query: `event-stream`, `colors.js` and `node-ipc` all
became emergencies because nobody could answer it quickly.

### 3 · Bus factor — a degree count and a reachability count, together

`GET /api/analysis/bus-factor?depth=4&max_maintainers=1`

```cypher
MATCH (m:Maintainer)-[:MAINTAINS]->(p:Package)
WITH p, collect(m) AS maintainers
WHERE size(maintainers) <= $max_maintainers
MATCH (p)-[:HAS_VERSION]->(v:Version)
OPTIONAL MATCH (dependent:Version)-[deps:DEPENDS_ON*1..4]->(v)
WHERE all(d IN deps WHERE d.scope <> 'optional')
WITH p, maintainers, count(DISTINCT dependent) AS reachable_versions
OPTIONAL MATCH (proj:Project)-[:USES]->(:Version)-[deps2:DEPENDS_ON*0..4]->(:Version)<-[:HAS_VERSION]-(p)
WHERE all(d IN deps2 WHERE d.scope <> 'optional')
WITH p, maintainers, reachable_versions, count(DISTINCT proj) AS projects_at_risk
WHERE projects_at_risk > 0
RETURN p.name, size(maintainers) AS maintainer_count, reachable_versions, projects_at_risk,
       projects_at_risk * 1000 + reachable_versions AS risk_score
ORDER BY risk_score DESC
```

This is the query a relational schema handles worst: an aggregate over the
maintainer edge, joined against a transitive closure over a different edge,
scored together. Ranking deliberately weights *applications that ship the
package* far above raw dependent count.

![Choke points](docs/chokepoints.png)

### 4 · License contamination — same shape, different terminal

`GET /api/projects/{name}/licenses?depth=4`

```cypher
MATCH (proj:Project {name: $project})-[:USES]->(root:Version)
MATCH path = (root)-[deps:DEPENDS_ON*0..4]->(dep:Version)-[:LICENSED_UNDER]->(l:License)
WHERE all(d IN deps WHERE d.scope = 'runtime')       -- dev deps don't ship
  AND l.category IN $categories
WITH l, dep, min(length(path) - 1) AS hops,
     collect([n IN nodes(path)[..-1] | n.package + '@' + n.version])[0] AS chain
RETURN l.spdx, l.category, dep.package, hops, chain
ORDER BY CASE category WHEN 'network-copyleft' THEN 0 WHEN 'strong-copyleft' THEN 1 ELSE 2 END, hops
```

`scope = 'runtime'` (not `<> 'optional'`) is the point: a GPL build tool is
fine; a GPL library in the shipped artifact is a legal problem. The filter is
applied *during* the traversal.

### 5 · Shortest path between two packages

`GET /api/analysis/path?fromEcosystem=npm&from=tailwindcss&toEcosystem=npm&to=brace-expansion`

```cypher
MATCH (a:Package {ecosystem: $from_ecosystem, name: $from_name})-[:HAS_VERSION]->(av:Version)
MATCH (b:Package {ecosystem: $to_ecosystem,   name: $to_name})-[:HAS_VERSION]->(bv:Version)
MATCH path = shortestPath((av)-[:DEPENDS_ON*1..8]->(bv))
RETURN [n IN nodes(path) | {package: n.package, version: n.version}] AS nodes, length(path) AS hops
```

→ `tailwindcss → sucrase → glob → minimatch → brace-expansion` (4 hops). One
line of Cypher; a hand-written BFS in SQL.

### 6 · Neighbourhood for the explorer

`GET /api/packages/{ecosystem}/{name}/graph?depth=2` collects the up- and
downstream node set, then the edges *induced* on that set. Two stages rather
than unwinding path relationships, so the result stays well-formed when a
package has no dependents, no dependencies, or neither.

![Explorer](docs/explorer.png)

### 7 · Maintainer collaboration network

`GET /api/analysis/maintainers/{username}/network` — a two-hop pattern through
shared packages, `(m)-[:MAINTAINS]->(pkg)<-[:MAINTAINS]-(peer)`. The classic
"friends of friends" shape, one line here.

---

## Running it

### 1 · Create a CognoDB instance

1. Sign up at **https://console.cognodb.com/signup** — the free tier needs no
   credit card.
2. Create a free **c0** instance and pick a region. It provisions in under a
   minute.
3. Copy the connection URI (`bolt+s://<instance-id>.databases.cognodb.cloud`)
   and the generated password for user `cognodb`. **The password is shown
   exactly once** — download it now.

### 2 · Configure

```bash
git clone <this-repo> && cd depgraph
cp .env.example .env
# edit .env: COGNODB_URI and COGNODB_PASSWORD
```

`.env` is git-ignored. Nothing in this repository contains a credential.

### 3 · Backend + seed

```bash
cd backend
python -m venv .venv && source .venv/bin/activate     # Python 3.11+
pip install -r requirements.txt

python -m scripts.seed --dry-run    # build + validate the dataset, no DB needed
python -m scripts.seed              # create constraints, wipe, load (~8 s)

uvicorn app.main:app --reload       # http://127.0.0.1:8000  (docs at /docs)
```

`seed.py` flags:

| flag | effect |
|---|---|
| `--dry-run` | assemble and validate the dataset without touching a database |
| `--keep` | load without wiping first |
| `--extra N` | size of the synthetic long tail (default 420) |

### 4 · Frontend

```bash
cd frontend
npm install
npm run dev                          # http://localhost:5173
```

In development Vite proxies `/api` and `/health` to `127.0.0.1:8000`, so no CORS
configuration is needed. For a deployed frontend, set `VITE_API_BASE` to the API
origin.

### 5 · Tests

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest -q                  # 21 tests, no database required
```

`app.db.run_query` is the single choke point every route goes through, so
stubbing it exercises routing, validation, error translation and response
shaping with no instance in the loop. A second suite validates the dataset:
every dependency target exists, every advisory points at a declared version,
exactly one release per package is marked latest, the graph is acyclic, and the
build is deterministic.

---

## Project structure

```
depgraph/
├── .env.example              # the only place credentials are described
├── render.yaml               # API blueprint (secrets marked sync:false)
├── backend/
│   ├── app/
│   │   ├── main.py           # app factory, CORS, exception handlers, lifespan
│   │   ├── config.py         # pydantic-settings; every value from the env
│   │   ├── db.py             # driver lifecycle, run_query/run_write, type coercion
│   │   ├── errors.py         # one JSON error envelope for the whole API
│   │   ├── queries.py        # every Cypher statement in the application
│   │   ├── data/catalog.py   # the curated seed data
│   │   └── routers/          # meta · projects · packages · analysis
│   ├── scripts/seed.py       # dataset assembly, validation, batched load
│   └── tests/                # test_api.py (no DB) · test_seed.py (no DB)
└── frontend/
    ├── src/lib/api.js        # fetch wrapper + useApi(loading/error/empty) hook
    ├── src/components/       # Layout · States · Primitives · DependencyGraph
    └── src/pages/            # Overview · ProjectDetail · Explorer · ChokePoints · Advisories
```

---

## Engineering notes

### Configuration and secrets

`app/config.py` reads everything from the environment via `pydantic-settings`.
There is no credential default anywhere in the codebase. If `COGNODB_PASSWORD`
is missing the app still starts, still serves `/health`, and reports
`{"connected": false, "reason": "unconfigured"}` — a misconfigured deploy tells
you what is wrong instead of crash-looping.

### Parameterisation, and the one honest exception

Every runtime value reaches the database as a driver parameter. The single thing
Cypher cannot parameterise is the upper bound of a variable-length pattern —
`[:DEPENDS_ON*1..$depth]` is not valid Cypher.

Rather than interpolate a request value into a query string, the depth-bounded
statements are **pre-rendered at import time** from a fixed range of integers:

```python
def _by_depth(template: str) -> dict[int, str]:
    return {d: template.replace("{{DEPTH}}", str(d)) for d in range(MIN_DEPTH, MAX_DEPTH + 1)}
```

A request can only *select* one of six pre-built statements; it can never
contribute a character to one. FastAPI rejects out-of-range depths with a 422
before the database is touched, and `pick_depth()` clamps as a second guard.
There is a test for this
([`test_api.py`](backend/tests/test_api.py) — `test_user_input_travels_as_parameters_not_as_cypher`).

### When the database is unreachable

`db.py` translates driver exceptions into two application errors, and `main.py`
maps them to responses:

| Driver exception | Application error | HTTP | What the UI shows |
|---|---|---|---|
| `ServiceUnavailable`, `SessionExpired`, `TransientError`, `OSError` | `DatabaseUnavailable` | 503 | red banner + retry button |
| `AuthError` | `DatabaseUnavailable` (with a credentials hint) | 503 | same, different hint |
| `ClientError` / other `Neo4jError` | `QueryFailed` | 500 | generic message; the Cypher never reaches the client |

Every response uses one envelope, so the frontend has exactly one error
component:

```json
{ "error": { "kind": "database_unavailable", "message": "…", "hint": "…" } }
```

![Database unavailable](docs/error-state.png)

The driver is created once in the lifespan handler and `verify_connectivity()`
is called at startup — but **startup never fails**. If CognoDB is down when the
process boots, the API comes up, `/health` reports it, and `get_driver()`
rebuilds lazily on the next request. A free-tier instance that was briefly
asleep should not require a redeploy.

Pool settings are tuned for the c0 tier: 12 connections, 15 s acquisition
timeout, 20 s query timeout — fail fast and loudly rather than hang.

### Frontend

- **Three states, centralised.** `useApi` returns `{ data, error, loading, retry }`
  and `components/States.jsx` owns the skeleton, empty and error presentations,
  so a new page cannot ship without them. Empty states are specific: "nothing
  published is reachable within 4 hops of this lockfile — increase the depth to
  look further" rather than "no data".
- **A persistent connection banner.** `/health` is polled by the layout; if
  CognoDB is unreachable, every page says so at the top rather than showing an
  empty table that looks like good news.
- **Colour is never the only channel.** Severity is a reserved status palette
  (critical / serious / warning / neutral), and every use is paired with a text
  label. Bars carry a labelled legend; the graph carries a legend and a hover
  tooltip. Contrast of every status colour was measured against the three navy
  surfaces (lowest 3.26:1 for a mark, ≥4.5:1 for anything carrying text).
- **The force graph is 30 KB, not a library.** `d3-force` computes positions;
  React owns the SVG. No direct DOM mutation, no reconciliation fights, full
  control over the mark specs.
- **Hash routing**, so deep links work on any static host without rewrite rules.

---

## About the dataset

Being precise about this matters, because a security tool that overstates its
data is worse than no tool.

**Real:**

- Package names, ecosystems, and dependency relationships mirror the real npm
  and PyPI ecosystems. `express` really does depend on `body-parser` and `qs`;
  `fastapi` really does depend on `starlette` and `pydantic`; the
  `tailwindcss → sucrase → glob → minimatch → brace-expansion` chain is a real
  build-time dependency chain.
- Advisory identifiers (53 of them, mostly CVEs plus one GHSA) and the nature of
  each flaw are taken from real published advisories.

**Simplified or synthetic:**

- **Severity bands, CVSS scores and fixed-in versions are simplified** for the
  demo. This is not an authoritative advisory feed — use
  [OSV](https://osv.dev) or the GitHub Advisory Database for real decisions.
- **Maintainer identities are synthetic.** Real maintainers' names are
  deliberately not used. The bus-factor analysis is about graph shape.
- **Applications are fictional**, built to exercise the model — including
  `atlas-console`, deliberately pinned to latest everything as a control group.
- **Version resolution is simplified**: the seeder points each package's *latest*
  release at the latest release of every dependency, and older releases at the
  versions authored in `catalog.py`. Real resolvers do considerably more.
- **The long tail is generated.** ~420 of the 545 packages are deterministically
  generated (seed 20260820) with plausible names and fan-out, so the instance
  holds a realistic number of nodes without inventing thousands of fake CVEs.
  They are visibly synthetic by name (`iron-spindle-schema`) — that is
  intentional.

---

## Deployment

**API — Render.** `render.yaml` is a blueprint; import the repo as a Blueprint
and Render prompts for `COGNODB_URI`, `COGNODB_PASSWORD` and `CORS_ORIGINS`
(they are marked `sync: false`, so they are never in the repository). Health
check path is `/health`.

**Frontend — Vercel.** Root directory `frontend`, framework preset Vite. Set one
environment variable:

```
VITE_API_BASE = https://<your-api>.onrender.com
```

`app/main.py` already allows any `*.vercel.app` origin via regex, so preview
deployments work without reconfiguring CORS.

**Keep the CognoDB instance running** while the submission is under review.

---

## What I would do next

- **Real advisory ingestion** from the OSV API, on a schedule, instead of a
  curated file — the model does not change, only the loader.
- **SBOM upload**: parse an uploaded `package-lock.json` or `poetry.lock` into a
  `Project` subgraph, which turns the demo into something usable.
- **Fix suggestions**: for each reachable advisory, find the minimum set of
  *direct* dependency bumps that removes every path to it — a set-cover over the
  path set, and a genuinely nice graph problem.
- **Temporal edges**: `AFFECTED_BY` with `introduced`/`fixed` timestamps would
  let the graph answer "how long were we exposed?", which is the question that
  actually shows up in a post-mortem.

---

Built by **KK** · [github.com/kksingh000](https://github.com/kksingh000)

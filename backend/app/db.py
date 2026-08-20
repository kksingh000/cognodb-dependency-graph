"""Neo4j-driver access layer for CognoDB.

CognoDB speaks openCypher over Bolt 5.x, so the official `neo4j` driver is used
directly. This module owns the single long-lived Driver instance, exposes one
`run_query` helper that every route goes through, and translates driver-level
failures into a `DatabaseUnavailable` error the API layer can render as a clean
503 instead of a stack trace.
"""

from __future__ import annotations

import logging
from contextlib import contextmanager
from typing import Any, Iterator

from neo4j import Driver, GraphDatabase, Record
from neo4j.exceptions import (
    AuthError,
    ClientError,
    ConfigurationError,
    Neo4jError,
    ServiceUnavailable,
    SessionExpired,
    TransientError,
)

from .config import Settings, get_settings

log = logging.getLogger("depgraph.db")

_driver: Driver | None = None


class DatabaseUnavailable(RuntimeError):
    """Raised when CognoDB cannot be reached, authenticated against, or configured."""

    def __init__(self, message: str, *, hint: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.hint = hint


class QueryFailed(RuntimeError):
    """Raised when Cypher was rejected by the server (our bug, not a network one)."""

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.code = code


def build_driver(settings: Settings) -> Driver:
    """Create a Driver. Does not connect — Bolt connects lazily on first use."""
    if not settings.is_configured:
        raise DatabaseUnavailable(
            "CognoDB connection details are not configured.",
            hint="Set COGNODB_URI and COGNODB_PASSWORD in your environment (.env).",
        )
    try:
        return GraphDatabase.driver(
            settings.cognodb_uri,
            auth=(settings.cognodb_user, settings.cognodb_password),
            max_connection_pool_size=settings.max_connection_pool_size,
            connection_acquisition_timeout=settings.connection_acquisition_timeout,
            connection_timeout=10.0,
            max_transaction_retry_time=8.0,
            user_agent="depgraph/1.0",
        )
    except ConfigurationError as exc:  # malformed URI / scheme
        raise DatabaseUnavailable(
            f"Invalid CognoDB URI: {exc}",
            hint="URI should look like bolt+s://<instance-id>.databases.cognodb.cloud",
        ) from exc


def init_driver() -> Driver | None:
    """Called once at startup. Never raises: a missing DB must not stop the API."""
    global _driver
    settings = get_settings()
    try:
        _driver = build_driver(settings)
        _driver.verify_connectivity()
        log.info("Connected to CognoDB at %s", settings.cognodb_uri)
    except DatabaseUnavailable as exc:
        log.warning("CognoDB not configured: %s", exc.message)
    except Exception as exc:  # noqa: BLE001 - startup must survive anything
        log.warning("CognoDB unreachable at startup (%s). Will retry per request.", exc)
    return _driver


def close_driver() -> None:
    global _driver
    if _driver is not None:
        _driver.close()
        _driver = None


def get_driver() -> Driver:
    """Return the driver, rebuilding it if startup happened before the DB was up."""
    global _driver
    if _driver is None:
        _driver = build_driver(get_settings())
    return _driver


@contextmanager
def session() -> Iterator[Any]:
    settings = get_settings()
    driver = get_driver()
    with driver.session(database=settings.cognodb_database) as s:
        yield s


def _to_dbunavailable(exc: Exception) -> DatabaseUnavailable:
    return DatabaseUnavailable(
        "Could not reach the CognoDB instance.",
        hint=(
            "Check that the instance is running in the CognoDB console and that "
            "COGNODB_URI / COGNODB_PASSWORD are correct."
        ),
    )


def run_query(cypher: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Run a read query with parameters and return plain dicts.

    `params` is always passed to the driver as parameters — no Cypher string is
    ever built by concatenating user input.
    """
    settings = get_settings()
    params = params or {}
    try:
        with session() as s:
            result = s.run(cypher, parameters=params, timeout=settings.query_timeout)
            return [_record_to_dict(r) for r in result]
    except (ServiceUnavailable, SessionExpired, TransientError, OSError) as exc:
        log.error("CognoDB unavailable: %s", exc)
        raise _to_dbunavailable(exc) from exc
    except AuthError as exc:
        raise DatabaseUnavailable(
            "CognoDB rejected the credentials.",
            hint="The password is shown once at instance creation; regenerate it if lost.",
        ) from exc
    except ClientError as exc:
        raise QueryFailed(exc.message or str(exc), code=exc.code) from exc
    except Neo4jError as exc:  # anything else server-side
        raise QueryFailed(str(exc), code=getattr(exc, "code", None)) from exc


def run_write(cypher: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    """Run a write query in a managed transaction and return the counters."""
    settings = get_settings()
    params = params or {}

    def _work(tx):
        result = tx.run(cypher, parameters=params)
        records = [_record_to_dict(r) for r in result]
        summary = result.consume()
        return {
            "records": records,
            "counters": dict(summary.counters.__dict__) if summary.counters else {},
        }

    try:
        with session() as s:
            return s.execute_write(_work)
    except (ServiceUnavailable, SessionExpired, TransientError, OSError) as exc:
        raise _to_dbunavailable(exc) from exc
    except AuthError as exc:
        raise DatabaseUnavailable("CognoDB rejected the credentials.") from exc
    except Neo4jError as exc:
        raise QueryFailed(str(exc), code=getattr(exc, "code", None)) from exc


def _record_to_dict(record: Record) -> dict[str, Any]:
    return {key: _value(record[key]) for key in record.keys()}


def _value(v: Any) -> Any:
    """Convert driver types (Node, Relationship, Path, temporal) to JSON-safe data."""
    from neo4j.graph import Node, Path, Relationship
    from neo4j.time import Date, DateTime

    if isinstance(v, Node):
        return {"_id": v.element_id, "_labels": sorted(v.labels), **{k: _value(x) for k, x in v.items()}}
    if isinstance(v, Relationship):
        return {
            "_id": v.element_id,
            "_type": v.type,
            "_start": v.start_node.element_id if v.start_node else None,
            "_end": v.end_node.element_id if v.end_node else None,
            **{k: _value(x) for k, x in v.items()},
        }
    if isinstance(v, Path):
        return {"nodes": [_value(n) for n in v.nodes], "relationships": [_value(r) for r in v.relationships]}
    if isinstance(v, (Date, DateTime)):
        return v.iso_format()
    if isinstance(v, list):
        return [_value(x) for x in v]
    if isinstance(v, dict):
        return {k: _value(x) for k, x in v.items()}
    return v


def health() -> dict[str, Any]:
    """Cheap liveness probe used by /health and the UI's connection banner."""
    settings = get_settings()
    if not settings.is_configured:
        return {
            "connected": False,
            "reason": "unconfigured",
            "detail": "COGNODB_URI / COGNODB_PASSWORD are not set.",
        }
    try:
        rows = run_query("RETURN 1 AS ok")
        return {"connected": bool(rows and rows[0]["ok"] == 1), "reason": None, "detail": None}
    except DatabaseUnavailable as exc:
        return {"connected": False, "reason": "unreachable", "detail": exc.message, "hint": exc.hint}
    except QueryFailed as exc:
        return {"connected": False, "reason": "query_failed", "detail": exc.message}

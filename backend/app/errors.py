"""Uniform error envelope.

Every failure the UI can encounter arrives in the same shape, so the frontend
has exactly one error component to render:

    {"error": {"kind": "...", "message": "...", "hint": "..." }}
"""

from __future__ import annotations

import logging

from fastapi import Request
from fastapi.responses import JSONResponse

from .db import DatabaseUnavailable, QueryFailed

log = logging.getLogger("depgraph.errors")


def envelope(kind: str, message: str, hint: str | None = None) -> dict:
    return {"error": {"kind": kind, "message": message, "hint": hint}}


async def database_unavailable_handler(request: Request, exc: DatabaseUnavailable) -> JSONResponse:
    log.warning("503 %s: %s", request.url.path, exc.message)
    return JSONResponse(
        status_code=503,
        content=envelope("database_unavailable", exc.message, exc.hint),
    )


async def query_failed_handler(request: Request, exc: QueryFailed) -> JSONResponse:
    log.error("500 %s: %s (%s)", request.url.path, exc.message, exc.code)
    return JSONResponse(
        status_code=500,
        content=envelope(
            "query_failed",
            "The database rejected this query.",
            exc.code or None,
        ),
    )


async def unhandled_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception("500 %s", request.url.path)
    return JSONResponse(
        status_code=500,
        content=envelope("internal_error", "Something went wrong handling this request."),
    )

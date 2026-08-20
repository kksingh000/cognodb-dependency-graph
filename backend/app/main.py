"""FastAPI application entrypoint.

    uvicorn app.main:app --reload
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db import DatabaseUnavailable, QueryFailed, close_driver, init_driver
from .errors import database_unavailable_handler, query_failed_handler, unhandled_handler
from .routers import analysis, meta, packages, projects

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s :: %(message)s",
)

DESCRIPTION = """
A dependency **risk** graph over npm and PyPI, stored in CognoDB and queried with
openCypher over Bolt.

The questions this API answers are all about *paths*: which advisory is reachable
from a project's lockfile and through which chain, what breaks if a package is
yanked, and which single-maintainer packages sit under the most projects.
"""


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_driver()          # never raises: the API stays up if CognoDB is down
    yield
    close_driver()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="DepGraph — dependency risk graph",
        description=DESCRIPTION,
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/docs",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_origin_regex=r"https://.*\.vercel\.app",
        allow_credentials=False,
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    app.add_exception_handler(DatabaseUnavailable, database_unavailable_handler)
    app.add_exception_handler(QueryFailed, query_failed_handler)
    app.add_exception_handler(Exception, unhandled_handler)

    app.include_router(meta.router)
    app.include_router(projects.router)
    app.include_router(packages.router)
    app.include_router(analysis.router)
    return app


app = create_app()

"""Application configuration.

Every value comes from the environment. Nothing here has a credential default —
if COGNODB_PASSWORD is missing the app starts, serves /health, and tells the UI
the database is unconfigured instead of crashing on import.
"""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- CognoDB / Bolt connection -------------------------------------------
    cognodb_uri: str = ""              # bolt+s://<instance-id>.databases.cognodb.cloud
    cognodb_user: str = "cognodb"
    cognodb_password: str = ""
    cognodb_database: str = "neo4j"

    # --- Driver tuning -------------------------------------------------------
    # The free c0 instance allows up to 200 connections and has 0.5 vCPU.
    # A small pool and a short acquisition timeout keep failures fast and loud.
    max_connection_pool_size: int = 12
    connection_acquisition_timeout: float = 15.0
    query_timeout: float = 20.0

    # --- HTTP ----------------------------------------------------------------
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    app_env: str = "development"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_configured(self) -> bool:
        return bool(self.cognodb_uri and self.cognodb_password)


@lru_cache
def get_settings() -> Settings:
    return Settings()

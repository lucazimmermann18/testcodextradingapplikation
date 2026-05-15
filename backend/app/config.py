from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Trading Desk API"
    database_url: str = "postgresql+asyncpg://trader:trader@postgres:5432/trading"
    redis_url: str = "redis://redis:6379/0"
    cors_origins: list[str] = ["http://localhost:3000"]
    admin_token: str = "change-me-admin-token"
    ai_key_encryption_secret: str = "change-me-ai-secret"

    model_config = SettingsConfigDict(env_file=".env", env_nested_delimiter="__")


settings = Settings()

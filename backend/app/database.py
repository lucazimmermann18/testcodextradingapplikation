from collections.abc import AsyncGenerator

from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import settings


engine = create_async_engine(settings.database_url, echo=False)
async_session = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    async with async_session() as session:
        yield session


ORDER_COLUMN_MIGRATIONS = {
    "order_type": "VARCHAR(12) NOT NULL DEFAULT 'market'",
    "limit_price": "FLOAT NULL",
    "filled_at": "TIMESTAMP NULL",
}


def missing_order_columns(sync_connection) -> list[tuple[str, str]]:
    inspector = inspect(sync_connection)
    if not inspector.has_table("orders"):
        return []

    existing_columns = {column["name"] for column in inspector.get_columns("orders")}
    return [(name, ddl) for name, ddl in ORDER_COLUMN_MIGRATIONS.items() if name not in existing_columns]


async def init_db() -> None:
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
        migrations = await connection.run_sync(missing_order_columns)
        for column_name, column_definition in migrations:
            await connection.execute(text(f"ALTER TABLE orders ADD COLUMN {column_name} {column_definition}"))

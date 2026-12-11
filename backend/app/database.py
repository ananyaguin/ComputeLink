from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import NullPool

from .config import DATA_DIR, db_path

_engine = None
_Session = None


class Base(DeclarativeBase):
    pass


def engine():
    global _engine, _Session
    if _engine is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        _engine = create_engine(
            "sqlite:///" + db_path(),
            connect_args={"check_same_thread": False, "timeout": 5},
            poolclass=NullPool,
        )

        @event.listens_for(_engine, "connect")
        def _pragma(dbapi_connection, _record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

        _Session = sessionmaker(bind=_engine, expire_on_commit=False)
    return _engine


def SessionLocal():
    engine()
    if _Session is None:
        raise RuntimeError("database session factory was not initialized")
    return _Session()


def get_db():
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

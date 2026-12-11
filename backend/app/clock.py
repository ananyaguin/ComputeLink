from datetime import datetime, timedelta, timezone

_offset = 0.0


def now() -> datetime:
    current = datetime.now(timezone.utc).replace(tzinfo=None)
    if _offset:
        return current + timedelta(seconds=_offset)
    return current


def advance(seconds: float) -> None:
    global _offset
    _offset += seconds


def reset() -> None:
    global _offset
    _offset = 0.0

"""Fit the duration and unavailability models from a JSON list of measured rows.

    ai-service/.venv/bin/python ai-service/train.py rows.json

The file must be a list of objects with the fields accepted by POST /v1/train.
Holdout metrics in the printed JSON describe that file. They are not a scheduling result.
"""

import json
import sys
from pathlib import Path

from app.predict import train


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python train.py rows.json")
    rows = json.loads(Path(sys.argv[1]).read_text())
    if not isinstance(rows, list):
        raise SystemExit("The file must contain a JSON list of training rows.")
    print(json.dumps(train(rows), indent=2))


if __name__ == "__main__":
    main()

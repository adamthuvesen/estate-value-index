"""Populate the disposable buyer's brief through the running Next.js routes."""

import json
import os
import sys
from pathlib import Path

import httpx

from scripts.evi_tracker import Record, scan


def exercise(home: Path, port: int) -> None:
    origin = f"http://127.0.0.1:{port}"
    tracker = home / "tracker"
    tracker.mkdir(mode=0o700)
    snapshot = home / "homes"
    with httpx.Client(base_url=origin, headers={"Origin": origin}, trust_env=False) as client:

        def call(endpoint: str, body: Record | None) -> Record:
            path = f"/api/{endpoint}"
            response = client.get(path) if body is None else client.post(path, json=body)
            response.raise_for_status()
            return response.json()

        result = scan(tracker, call, snapshot)
    listings = json.loads(snapshot.read_text())["listings"]
    if set(result["listings"]) != {row["url"] for row in listings}:
        raise RuntimeError("Tracker lost a listing URL")


if __name__ == "__main__":
    if os.environ.get("EVI_BROWSER_FIXTURES") != str(Path.home()):
        raise RuntimeError("Missing isolated browser fixtures")
    exercise(Path.home(), int(sys.argv[1]))

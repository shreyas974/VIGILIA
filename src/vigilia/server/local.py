"""Run the research explorer on localhost; no real alert delivery or cloud setup."""

from __future__ import annotations

import argparse
import os
import secrets

import uvicorn

from vigilia.data.paths import data_root, repo_root
from vigilia.server.app import create_app


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8010)
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("port must be between 1024 and 65535")
    app = create_app(
        root=data_root(),
        database=":memory:",
        api_key=os.environ.get("VIGILIA_API_KEY") or secrets.token_urlsafe(32),
        repo=repo_root(),
        public_dashboard=True,
    )
    uvicorn.run(app, host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()

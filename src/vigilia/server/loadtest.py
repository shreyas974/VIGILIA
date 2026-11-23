"""Load test for the API target: 95% of requests within 300 ms at 50 requests a second.

Sends requests at a fixed rate to a running server and reports latency percentiles. The result
depends on the machine and on what else it is doing, so each run records both.

Usage::

    python -m vigilia.server.loadtest http://127.0.0.1:8000 --key KEY --rate 50 --seconds 30
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import platform
import time

import httpx
import numpy as np


async def run(base: str, key: str, rate: float, seconds: float) -> dict[str, object]:
    """Fire GET /v1/place/tiles/latest at ``rate`` per second; collect latencies."""
    latencies: list[float] = []
    failures = 0
    async with httpx.AsyncClient(base_url=base, headers={"X-API-Key": key}, timeout=10) as client:

        async def one() -> None:
            nonlocal failures
            start = time.perf_counter()
            try:
                response = await client.get("/v1/place/tiles/latest", params={"horizon": 1})
                ok = response.status_code == 200
            except httpx.HTTPError:
                ok = False
            latencies.append(time.perf_counter() - start)
            failures += not ok

        tasks = []
        begin = time.perf_counter()
        for i in range(int(rate * seconds)):
            delay = begin + i / rate - time.perf_counter()
            if delay > 0:
                await asyncio.sleep(delay)
            tasks.append(asyncio.create_task(one()))
        await asyncio.gather(*tasks)
    ms = np.array(latencies) * 1000
    return {
        "requests": int(ms.size),
        "failures": failures,
        "rate_per_s": rate,
        "p50_ms": float(np.percentile(ms, 50)),
        "p95_ms": float(np.percentile(ms, 95)),
        "p99_ms": float(np.percentile(ms, 99)),
        "target_met": bool(np.percentile(ms, 95) <= 300 and failures == 0),
        "machine": f"{platform.processor() or platform.machine()}, {os.cpu_count()} threads",
        "load_average_1min": os.getloadavg()[0],
    }


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("base")
    parser.add_argument("--key", required=True)
    parser.add_argument("--rate", type=float, default=50.0)
    parser.add_argument("--seconds", type=float, default=30.0)
    args = parser.parse_args(argv)
    print(json.dumps(asyncio.run(run(args.base, args.key, args.rate, args.seconds)), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

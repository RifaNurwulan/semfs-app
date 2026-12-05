import argparse
import asyncio
import statistics
import time

import httpx


async def _one(client: httpx.AsyncClient, url: str, headers: dict[str, str]) -> tuple[float, bool]:
    start = time.perf_counter()
    try:
        response = await client.get(url, headers=headers)
        ok = response.status_code == 200
    except Exception:
        ok = False
    return (time.perf_counter() - start) * 1000, ok


async def run(base_url: str, token: str, total: int, concurrency: int) -> None:
    headers = {"Authorization": f"Bearer {token}"}
    url = f"{base_url.rstrip('/')}/monitoring/summary?period=24h&metric_key=daya"
    limits = httpx.Limits(max_connections=concurrency, max_keepalive_connections=concurrency)
    timeout = httpx.Timeout(10.0)
    async with httpx.AsyncClient(limits=limits, timeout=timeout) as client:
        sem = asyncio.Semaphore(concurrency)
        results: list[tuple[float, bool]] = []

        async def worker() -> None:
            async with sem:
                results.append(await _one(client, url, headers))

        started = time.perf_counter()
        await asyncio.gather(*(worker() for _ in range(total)))
        elapsed = time.perf_counter() - started

    latencies = [ms for ms, ok in results if ok]
    success = sum(1 for _, ok in results if ok)
    p95 = statistics.quantiles(latencies, n=20)[18] if len(latencies) >= 20 else (max(latencies) if latencies else 0)
    print(f"total={total} concurrency={concurrency} success={success} failed={total-success}")
    print(f"elapsed_s={elapsed:.2f} rps={total/elapsed:.2f}")
    if latencies:
        print(f"avg_ms={statistics.mean(latencies):.2f} p95_ms={p95:.2f} max_ms={max(latencies):.2f}")
        print(f"nf01_p95_lt_2000={'yes' if p95 < 2000 else 'no'}")
    print(f"nf02_target_1000rps={'yes' if total/elapsed >= 1000 else 'no'}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--token", required=True)
    parser.add_argument("--total", type=int, default=1000)
    parser.add_argument("--concurrency", type=int, default=100)
    args = parser.parse_args()
    asyncio.run(run(args.base_url, args.token, args.total, args.concurrency))

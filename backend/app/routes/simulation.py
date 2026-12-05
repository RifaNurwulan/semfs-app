from fastapi import APIRouter, Depends, HTTPException, Query

from ..database import get_db
from ..deps import get_current_user

router = APIRouter(prefix="/simulation", tags=["Simulation"])


@router.get("/efficiency")
def simulate_efficiency(
    device_ids: list[str] = Query(default=[]),
    start_time: str | None = Query(None),
    end_time: str | None = Query(None),
    user=Depends(get_current_user),
    conn=Depends(get_db),
):
    if not device_ids:
        raise HTTPException(status_code=422, detail="Pilih minimal satu perangkat untuk disimulasikan")
    with conn.cursor() as cur:
        params = []
        time_filter = "er.time >= now() - INTERVAL '24 hours'"
        if start_time and end_time:
            time_filter = "er.time >= %s::timestamptz AND er.time < %s::timestamptz"
            params.extend([start_time, end_time])
        cur.execute(
            f"""
            WITH per_device AS (
                SELECT er.device_id,
                       pm.device_name,
                       COALESCE(GREATEST(
                           (array_agg(er.energy ORDER BY er.time DESC))[1]
                           - (array_agg(er.energy ORDER BY er.time ASC))[1], 0
                       ), 0) AS energy_kwh,
                       AVG(er.daya) AS avg_power_w
                FROM energy_readings er
                LEFT JOIN power_meters pm ON pm.device_id = er.device_id
                WHERE {time_filter}
                  AND er.energy IS NOT NULL
                GROUP BY er.device_id, pm.device_name
            )
            SELECT * FROM per_device ORDER BY energy_kwh DESC
            """,
            params,
        )
        rows = cur.fetchall()
        cur.execute("SELECT price_per_kwh FROM system_settings WHERE id = 1")
        tariff_row = cur.fetchone()
    price = float((tariff_row or {}).get("price_per_kwh") or 0)
    selected = set(device_ids)
    baseline_kwh = sum(float(r["energy_kwh"] or 0) for r in rows)
    removed_kwh = sum(float(r["energy_kwh"] or 0) for r in rows if r["device_id"] in selected)
    simulated_kwh = max(baseline_kwh - removed_kwh, 0)
    saved_kwh = baseline_kwh - simulated_kwh
    items = []
    for r in rows:
        energy_kwh = float(r["energy_kwh"] or 0)
        included = r["device_id"] not in selected
        items.append({
            "device_id": r["device_id"],
            "device_name": r["device_name"],
            "energy_kwh": energy_kwh,
            "avg_power_w": float(r["avg_power_w"] or 0),
            "simulated_off": r["device_id"] in selected,
            "simulated_energy_kwh": 0.0 if r["device_id"] in selected else energy_kwh,
            "cost_idr": energy_kwh * price,
            "simulated_cost_idr": 0.0 if r["device_id"] in selected else energy_kwh * price,
        })
    return {
        "baseline_energy_kwh": baseline_kwh,
        "simulated_energy_kwh": simulated_kwh,
        "saved_energy_kwh": saved_kwh,
        "saved_percent": (saved_kwh / baseline_kwh * 100) if baseline_kwh else 0,
        "baseline_cost_idr": baseline_kwh * price,
        "simulated_cost_idr": simulated_kwh * price,
        "saved_cost_idr": saved_kwh * price,
        "price_per_kwh": price,
        "items": items,
    }

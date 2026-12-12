import argparse
import asyncio
import logging
import os
import signal
from datetime import datetime, timezone

import psycopg2
from dotenv import load_dotenv
from psycopg2.extras import Json, RealDictCursor
from pymodbus.client import AsyncModbusTcpClient

from app.polling_config import read_interval_from_environment
from app.sample_data import sample_metric_value
from app.modbus_registers import (
    DEFAULT_REGISTER_MAP,
    MEASUREMENT_DB_COLUMNS,
    MEASUREMENT_FIELDS,
    ModbusRegisterReadError,
    read_measurements_async,
    register_config_from_map,
)

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise SystemExit("DATABASE_URL belum diisi di file .env")

READ_INTERVAL = read_interval_from_environment()
DEFAULT_READ_INTERVAL = READ_INTERVAL
RECONNECT_INTERVAL = float(os.getenv("RECONNECT_INTERVAL", "5"))
CONFIG_REFRESH = float(os.getenv("CONFIG_REFRESH", "15"))
CONNECT_TIMEOUT = 3

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("modbus_reader")


def connect_db():
    return psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)


def load_configs() -> tuple[dict[str, dict], float]:
    conn = connect_db()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT device_id, ip_address, port, virtual_id, register_address, register_map, register_config "
                "FROM power_meters WHERE enabled ORDER BY device_id"
            )
            configs = {row["device_id"]: row for row in cur.fetchall()}
            cur.execute(
                """
                SELECT COALESCE(poll_interval_seconds, %s) AS poll_interval_seconds
                FROM system_settings
                WHERE id = 1
                """,
                (DEFAULT_READ_INTERVAL,),
            )
            settings = cur.fetchone()
            if settings is None:
                raise RuntimeError("Pengaturan polling belum tersedia di database")
            return configs, float(settings["poll_interval_seconds"])
    finally:
        conn.close()


def fingerprint(cfg: dict) -> tuple:
    register_config = cfg.get("register_config") or register_config_from_map(
        cfg.get("register_map") or DEFAULT_REGISTER_MAP
    )
    return (
        cfg["ip_address"],
        cfg["port"],
        cfg["virtual_id"],
        tuple(tuple(sorted(item.items())) for item in register_config),
    )


def _set_device_status(device_id: str, status: str) -> None:
    conn = connect_db()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE power_meters SET status = %s WHERE device_id = %s AND status <> %s",
                (status, device_id, status),
            )
        conn.commit()
    finally:
        conn.close()


def _store_readings(cfg: dict, measurements: dict[str, float]) -> None:
    currents = [measurements.get(f"i_{phase}_a") for phase in ("r", "s", "t")]
    voltages = [measurements.get(f"v_{phase}n_v") for phase in ("r", "s", "t")]
    current = sum(currents) / 3 if all(value is not None for value in currents) else None
    voltage = sum(voltages) / 3 if all(value is not None for value in voltages) else None
    power = measurements["p_total_kw"] * 1000 if "p_total_kw" in measurements else None
    captured_at = datetime.now(timezone.utc)
    temperatur = measurements.get("temperatur")
    efisiensi = measurements.get("efisiensi")
    columns = (
        "time", "device_id", "arus", "tegangan", "daya", "energy",
        *MEASUREMENT_DB_COLUMNS,
        "temperatur_is_simulated", "efisiensi_is_simulated", "register_values",
    )
    values = (
        captured_at, cfg["device_id"], current, voltage, power,
        measurements.get("kwh_del"),
        *(measurements.get(field) for field in MEASUREMENT_FIELDS),
        temperatur if temperatur is not None else sample_metric_value(cfg["device_id"], "temperatur", captured_at),
        efisiensi if efisiensi is not None else sample_metric_value(cfg["device_id"], "efisiensi", captured_at),
        temperatur is None,
        efisiensi is None,
        Json(measurements),
    )
    conn = connect_db()
    try:
        with conn.cursor() as cur:
            placeholders = ", ".join(["%s"] * len(columns))
            cur.execute(
                f"INSERT INTO energy_readings ({', '.join(columns)}) VALUES ({placeholders})",
                values,
            )
            cur.execute(
                "UPDATE power_meters SET status = 'online' WHERE device_id = %s",
                (cfg["device_id"],),
            )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


async def _wait(stop: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(stop.wait(), timeout=seconds)
    except asyncio.TimeoutError:
        pass


async def _safe_status(device_id: str, status: str) -> None:
    try:
        await asyncio.to_thread(_set_device_status, device_id, status)
    except psycopg2.Error:
        log.exception("Tidak dapat memperbarui status device %s", device_id)


async def poll_device(cfg: dict, stop: asyncio.Event) -> None:
    device_id = cfg["device_id"]
    unit = cfg["virtual_id"] if cfg["virtual_id"] is not None else 1
    register_config = cfg.get("register_config") or register_config_from_map(
        cfg.get("register_map") or DEFAULT_REGISTER_MAP
    )
    while not stop.is_set():
        client = AsyncModbusTcpClient(
            cfg["ip_address"],
            port=cfg["port"],
            timeout=CONNECT_TIMEOUT,
        )
        try:
            if not await client.connect():
                await _safe_status(device_id, "offline")
                log.warning(
                    "Gagal connect ke %s:%s, coba lagi dalam %.0f detik",
                    cfg["ip_address"], cfg["port"], RECONNECT_INTERVAL,
                )
                await _wait(stop, RECONNECT_INTERVAL)
                continue
            log.info("Tersambung ke %s:%s (device %s)", cfg["ip_address"], cfg["port"], device_id)
            while not stop.is_set():
                try:
                    measurements = await read_measurements_async(client, unit, register_config)
                    await asyncio.to_thread(_store_readings, cfg, measurements)
                    log.info(
                        "Pembacaan berhasil: %s parameter; device=%s",
                        len(measurements), device_id,
                    )
                    await _wait(stop, READ_INTERVAL)
                except ModbusRegisterReadError as exc:
                    log.error("Nilai register Modbus tidak valid untuk %s: %s", device_id, exc)
                    await _safe_status(device_id, "error")
                    break
                except psycopg2.IntegrityError:
                    log.warning("Device %s sudah dihapus dari database; worker berhenti", device_id)
                    return
                except psycopg2.Error:
                    log.exception("Masalah database saat menyimpan pembacaan %s", device_id)
                    break
                except Exception as exc:
                    log.error(
                        "Koneksi ke %s:%s terputus: %s",
                        cfg["ip_address"], cfg["port"], type(exc).__name__,
                    )
                    await _safe_status(device_id, "offline")
                    break
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.error("Polling device %s gagal: %s", device_id, type(exc).__name__)
            await _safe_status(device_id, "offline")
        finally:
            client.close()
        await _wait(stop, RECONNECT_INTERVAL)


async def run() -> None:
    global READ_INTERVAL
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()

    def shutdown(*_):
        loop.call_soon_threadsafe(stop.set)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    workers: dict[str, tuple[tuple, asyncio.Task]] = {}
    log.info("modbus_reader berjalan; konfigurasi device dibaca tiap %.0f detik", CONFIG_REFRESH)
    try:
        while not stop.is_set():
            try:
                wanted, poll_interval = await asyncio.to_thread(load_configs)
            except (psycopg2.Error, RuntimeError, TypeError, ValueError):
                log.exception("Tidak bisa membaca konfigurasi device")
                await _wait(stop, CONFIG_REFRESH)
                continue

            interval_changed = poll_interval != READ_INTERVAL
            if interval_changed:
                log.info("Interval polling berubah menjadi %.0f detik", poll_interval)
                READ_INTERVAL = poll_interval
                for _, task in workers.values():
                    task.cancel()
                if workers:
                    await asyncio.gather(
                        *(task for _, task in workers.values()),
                        return_exceptions=True,
                    )
                workers.clear()

            for device_id, (current_fingerprint, task) in list(workers.items()):
                cfg = wanted.get(device_id)
                if cfg is None or fingerprint(cfg) != current_fingerprint or task.done():
                    if cfg is None:
                        log.info("%s dinonaktifkan/dihapus -> polling dihentikan", device_id)
                    elif fingerprint(cfg) != current_fingerprint:
                        log.info("%s konfigurasi berubah -> polling dimulai ulang", device_id)
                    elif task.done() and not task.cancelled() and task.exception() is not None:
                        log.error("Polling device %s berhenti: %s", device_id, task.exception())
                    task.cancel()
                    workers.pop(device_id)

            for device_id, cfg in wanted.items():
                if device_id not in workers:
                    workers[device_id] = (
                        fingerprint(cfg),
                        asyncio.create_task(poll_device(cfg, stop), name=f"poll-{device_id}"),
                    )
            await _wait(stop, CONFIG_REFRESH)
    finally:
        for _, task in workers.values():
            task.cancel()
        if workers:
            await asyncio.gather(*(task for _, task in workers.values()), return_exceptions=True)
    log.info("modbus_reader berhenti")


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    asyncio.run(run())

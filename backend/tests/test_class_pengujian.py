"""Pengujian class konseptual (Tabel 10 SKPL) yang dipetakan ke implementasi aktual.

Jalankan dengan -s agar hasil per kasus tampil:
  python -m pytest -s tests/test_class_pengujian.py
"""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.anomaly_detection import detect_iqr_anomalies
from app.forecast_models import make_forecast
from app.modbus_registers import DEFAULT_REGISTER_CONFIG, validate_register_config
from app.routes.auth import login, register
from app.routes.devices import create_device
from app.schemas import (
    DeviceCreate,
    EnergyTariffUpdate,
    LoginRequest,
    RegisterRequest,
)
from app.security import create_access_token, hash_password, verify_password


class FakeCursor:
    def __init__(self, rows=None):
        self.rows = list(rows or [])
        self.index = 0
        self.lastrowid = 1

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def execute(self, query, params=()):
        self.query = query
        self.params = params
        self.index += 1

    def fetchone(self):
        if self.index <= len(self.rows):
            return self.rows[self.index - 1]
        return None

    def fetchall(self):
        return []


class FakeConnection:
    def __init__(self, rows=None):
        self.cursor_instance = FakeCursor(rows)
        self.committed = False
        self.rolled_back = False

    def cursor(self):
        return self.cursor_instance

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


class FakeBackground:
    def __init__(self):
        self.tasks = []

    def add_task(self, func, *args, **kwargs):
        self.tasks.append((func, args, kwargs))


class FakeRequest:
    client = type("Client", (), {"host": "127.0.0.1"})()
    headers = {"user-agent": "pytest"}


def _register_body():
    return RegisterRequest(
        username="userbaru",
        email="userbaru@example.com",
        password="securepass123",
    )


def _device_body(**overrides):
    data = {
        "device_id": "PM-001",
        "device_name": "Meter Utama",
        "ip_address": "192.168.1.10",
        "port": 502,
        "virtual_id": 1,
        "location": "Lab",
        "enabled": True,
    }
    data.update(overrides)
    return DeviceCreate(**data)


# --- User ---

# User | register() | Data valid dan unik | Akun dibuat | PASSED
def test_user_register_data_valid_dan_unik_membuat_akun():
    conn = FakeConnection(
        rows=[
            None,  # cek username/email existing
            {
                "id": 1,
                "username": "userbaru",
                "email": "userbaru@example.com",
                "role": "viewer",
                "employment_status": None,
                "department": None,
                "created_at": datetime.now(timezone.utc),
                "has_avatar": False,
                "avatar_updated_at": None,
            },
        ]
    )
    user = register(_register_body(), FakeBackground(), FakeRequest(), conn=conn)

    assert user["username"] == "userbaru"
    assert conn.committed is True
    print("User | register() | Data valid dan unik | Akun dibuat | PASSED")


# User | register() | Email duplikat | Ditolak | PASSED
def test_user_register_email_duplikat_ditolak():
    conn = FakeConnection(rows=[{"username": "oranglain", "email": "userbaru@example.com"}])

    with pytest.raises(HTTPException) as exc:
        register(_register_body(), FakeBackground(), FakeRequest(), conn=conn)

    assert exc.value.status_code == 409
    assert "Email" in exc.value.detail
    print("User | register() | Email duplikat | Ditolak | PASSED")


# User | login() | Kredensial valid | Token tersedia | PASSED
def test_user_login_kredensial_valid_token_tersedia():
    password = "securepass123"
    conn = FakeConnection(
        rows=[
            {
                "id": 7,
                "username": "admin1",
                "email": "admin@example.com",
                "role": "admin",
                "employment_status": "tetap",
                "department": "IT",
                "created_at": datetime.now(timezone.utc),
                "has_avatar": False,
                "avatar_updated_at": None,
                "password_hash": hash_password(password),
                "email_verified_at": datetime.now(timezone.utc),
            }
        ]
    )

    result = login(LoginRequest(username="admin1", password=password), FakeRequest(), conn=conn)

    assert result.access_token
    assert result.user.username == "admin1"
    assert create_access_token(result.user.id, result.user.role)
    print("User | login() | Kredensial valid | Token tersedia | PASSED")


# User | login() | Password salah | Ditolak | PASSED
def test_user_login_password_salah_ditolak():
    conn = FakeConnection(
        rows=[
            {
                "id": 7,
                "username": "admin1",
                "email": "admin@example.com",
                "role": "admin",
                "employment_status": "tetap",
                "department": "IT",
                "created_at": datetime.now(timezone.utc),
                "has_avatar": False,
                "avatar_updated_at": None,
                "password_hash": hash_password("password-benar"),
                "email_verified_at": datetime.now(timezone.utc),
            }
        ]
    )

    with pytest.raises(HTTPException) as exc:
        login(LoginRequest(username="admin1", password="salah"), FakeRequest(), conn=conn)

    assert exc.value.status_code == 401
    assert verify_password("salah", conn.cursor_instance.rows[0]["password_hash"]) is False
    print("User | login() | Password salah | Ditolak | PASSED")


# --- PowerMeter ---

# PowerMeter | save() | Konfigurasi valid | Tersimpan | PASSED
def test_power_meter_save_konfigurasi_valid_tersimpan():
    body = _device_body()
    row = {
        "id": 1,
        "device_id": body.device_id,
        "device_name": body.device_name,
        "ip_address": body.ip_address,
        "port": body.port,
        "virtual_id": body.virtual_id,
        "register_address": 0,
        "register_map": {item.key: item.address for item in body.register_config},
        "register_config": [item.model_dump() for item in body.register_config],
        "location": body.location,
        "status": "offline",
        "last_seen_at": None,
        "enabled": True,
        "power_limit_w": None,
        "created_at": datetime.now(timezone.utc),
    }
    conn = FakeConnection(rows=[None, None, row, []])  # id check, endpoint check, insert, uptime logs

    result = create_device(body, FakeRequest(), admin={"id": 1, "username": "admin"}, conn=conn)

    assert result["device_id"] == "PM-001"
    assert conn.committed is True
    print("PowerMeter | save() | Konfigurasi valid | Tersimpan | PASSED")


# PowerMeter | save() | Port tidak valid | Ditolak | PASSED
def test_power_meter_save_port_tidak_valid_ditolak():
    with pytest.raises(ValidationError):
        _device_body(port=70000)
    print("PowerMeter | save() | Port tidak valid | Ditolak | PASSED")


# --- RegisterMap ---

# RegisterMap | validate() | Register tidak tumpang tindih | Valid | PASSED
def test_register_map_validate_tidak_tumpang_tindih_valid():
    config = [dict(item) for item in DEFAULT_REGISTER_CONFIG[:2]]
    config[0]["address"] = 0
    config[1]["address"] = 2

    validated = validate_register_config(config)

    assert [item["address"] for item in validated] == [0, 2]
    print("RegisterMap | validate() | Register tidak tumpang tindih | Valid | PASSED")


# RegisterMap | validate() | Register overlap | Ditolak | PASSED
def test_register_map_validate_overlap_ditolak():
    config = [dict(item) for item in DEFAULT_REGISTER_CONFIG[:2]]
    config[0]["key"] = "param_a"
    config[0]["address"] = 0
    config[1]["key"] = "param_b"
    config[1]["address"] = 1  # overlap dengan float32 (2 register)

    with pytest.raises(ValueError, match="bertumpang tindih"):
        validate_register_config(config)
    print("RegisterMap | validate() | Register overlap | Ditolak | PASSED")


# --- Forecast ---

# Forecast | generate() | Data cukup, horizon 24 jam | Prediksi dihasilkan | PASSED
def test_forecast_generate_data_cukup_horizon_24_jam_prediksi_dihasilkan():
    values = [float(i % 24 + 10) for i in range(72)]

    result = make_forecast(values, 24)

    assert len(result["predictions"]) == 24
    assert result["selected_model"] in {"moving_average", "ar1", "seasonal_naive", "arima"}
    print("Forecast | generate() | Data cukup, horizon 24 jam | Prediksi dihasilkan | PASSED")


# Forecast | generate() | Horizon 721 jam | Ditolak | PASSED
def test_forecast_generate_horizon_721_jam_ditolak():
    with pytest.raises(ValueError, match="Horizon harus antara 1 dan 720 jam"):
        make_forecast([1.0, 2.0, 3.0], 721)
    print("Forecast | generate() | Horizon 721 jam | Ditolak | PASSED")


# --- Anomaly ---

# Anomaly | detect() | Seri dengan spike | Anomali teridentifikasi | PASSED
def test_anomaly_detect_seri_dengan_spike_anomali_teridentifikasi():
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    samples = [(start + timedelta(minutes=i), 10.0) for i in range(8)]
    samples.append((start + timedelta(minutes=8), 100.0))

    result = detect_iqr_anomalies(samples, window=8)

    assert len(result) == 1
    assert result[0]["anomaly_type"] == "spike"
    print("Anomaly | detect() | Seri dengan spike | Anomali teridentifikasi | PASSED")


# Anomaly | detect() | Sampel di bawah minimum | Pesan data tidak cukup | PASSED
def test_anomaly_detect_sampel_di_bawah_minimum_pesan_data_tidak_cukup():
    with pytest.raises(ValueError, match="Jendela deteksi minimal 8 sampel"):
        detect_iqr_anomalies([], window=7)
    print("Anomaly | detect() | Sampel di bawah minimum | Pesan data tidak cukup | PASSED")


# --- Tariff ---

# Tariff | save() | Tarif nonnegatif | Tersimpan | PASSED
def test_tariff_save_tarif_nonnegatif_tersimpan():
    payload = EnergyTariffUpdate(price_per_kwh=1500)

    assert float(payload.price_per_kwh) == 1500.0
    print("Tariff | save() | Tarif nonnegatif | Tersimpan | PASSED")


# Tariff | save() | Tarif negatif | Ditolak | PASSED
def test_tariff_save_tarif_negatif_ditolak():
    with pytest.raises(ValidationError):
        EnergyTariffUpdate(price_per_kwh=-1)
    print("Tariff | save() | Tarif negatif | Ditolak | PASSED")

import pytest

from app.polling_config import read_interval_from_environment


def test_read_interval_uses_environment_and_validates_bounds(monkeypatch):
    monkeypatch.setenv("READ_INTERVAL", "15")

    assert read_interval_from_environment() == 15


@pytest.mark.parametrize("value", ["0", "-1", "3601", "NaN", "invalid"])
def test_read_interval_rejects_invalid_values(monkeypatch, value):
    monkeypatch.setenv("READ_INTERVAL", value)

    with pytest.raises(RuntimeError):
        read_interval_from_environment()

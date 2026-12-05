from app.modbus_registers import DEFAULT_REGISTER_CONFIG, read_measurements
from dev.tools.modbus_simulator import build_registers
import pytest


class RegisterResponse:
    def __init__(self, registers):
        self.registers = registers

    def isError(self):
        return False


class SimulatorClient:
    def __init__(self, registers):
        self.registers = registers

    def read_holding_registers(self, address, count, slave):
        return RegisterResponse(self.registers[address:address + count])

    def read_input_registers(self, address, count, slave):
        return RegisterResponse(self.registers[address:address + count])


def test_simulator_registers_match_default_meter_map():
    values = read_measurements(SimulatorClient(build_registers()), 1, DEFAULT_REGISTER_CONFIG)
    assert values["v_r_v"] == 230
    assert values["p_total_kw"] == pytest.approx(6.9)
    assert values["kwh_del"] == pytest.approx(1234.5)

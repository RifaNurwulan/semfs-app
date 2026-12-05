import asyncio

import pytest

from app.modbus_registers import (
    ModbusRegisterReadError,
    encode_float32,
    read_measurements,
    read_measurements_async,
    validate_register_config,
)


class RegisterResponse:
    def __init__(self, registers):
        self.registers = registers

    def isError(self):
        return False


class RegisterClient:
    def __init__(self, registers):
        self.registers = registers

    def read_holding_registers(self, address, count, slave):
        return RegisterResponse(self.registers[address:address + count])

    def read_input_registers(self, address, count, slave):
        return RegisterResponse(self.registers[address:address + count])


class AsyncRegisterClient(RegisterClient):
    async def read_holding_registers(self, address, count, slave):
        return super().read_holding_registers(address, count, slave)

    async def read_input_registers(self, address, count, slave):
        return super().read_input_registers(address, count, slave)


def test_read_float_applies_word_order_and_scale():
    registers = list(encode_float32(123.5))
    config = [{
        "key": "daya",
        "parameter": "Daya",
        "unit": "W",
        "register_type": "holding",
        "address": 0,
        "data_type": "float32",
        "word_order": "little",
        "scale_factor": 10,
    }]
    assert read_measurements(RegisterClient(registers[::-1]), 1, config) == {"daya": 1235.0}


def test_async_register_reader_decodes_same_mapping():
    config = [{
        "key": "daya",
        "parameter": "Daya",
        "unit": "W",
        "register_type": "holding",
        "address": 0,
        "data_type": "float32",
    }]
    result = asyncio.run(read_measurements_async(AsyncRegisterClient(list(encode_float32(42.0))), 1, config))
    assert result == {"daya": 42.0}


def test_read_signed_int16_and_little_byte_order():
    config = [{
        "key": "arus",
        "parameter": "Arus",
        "unit": "A",
        "register_type": "input",
        "address": 0,
        "data_type": "int16",
        "byte_order": "little",
    }]
    assert read_measurements(RegisterClient([0xFFFF]), 1, config) == {"arus": -1.0}


def test_read_float_with_little_byte_order_within_each_register():
    big_endian = encode_float32(42.0)
    byte_swapped = [((register & 0xFF) << 8) | (register >> 8) for register in big_endian]
    config = [{
        "key": "daya",
        "parameter": "Daya",
        "unit": "W",
        "register_type": "holding",
        "address": 0,
        "data_type": "float32",
        "byte_order": "little",
    }]
    assert read_measurements(RegisterClient(byte_swapped), 1, config) == {"daya": 42.0}


def test_rejects_non_finite_scale_and_short_register_response():
    config = [{
        "key": "tegangan",
        "parameter": "Tegangan",
        "unit": "V",
        "register_type": "holding",
        "address": 0,
        "data_type": "float32",
        "scale_factor": float("inf"),
    }]
    with pytest.raises(ValueError, match="finite"):
        validate_register_config(config)
    config[0]["scale_factor"] = 1
    with pytest.raises(ModbusRegisterReadError, match="tidak lengkap"):
        read_measurements(RegisterClient([0]), 1, config)

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from pymodbus.datastore import ModbusSequentialDataBlock, ModbusServerContext, ModbusSlaveContext
from pymodbus.server import StartTcpServer

from app.modbus_registers import DEFAULT_REGISTER_MAP, MEASUREMENT_FIELDS, encode_float32


def build_registers() -> list[int]:
    values = {
        "v_r_v": 230.0,
        "v_s_v": 231.0,
        "v_t_v": 229.5,
        "v_rn_v": 230.0,
        "v_sn_v": 231.0,
        "v_tn_v": 229.5,
        "i_r_a": 10.2,
        "i_s_a": 9.8,
        "i_t_a": 10.0,
        "i_n_a": 0.4,
        "p_total_kw": 6.9,
        "q_total_kvar": 1.2,
        "s_total_kva": 7.0,
        "power_factor": 0.98,
        "frequency_hz": 50.0,
        "kwh_del": 1234.5,
        "kwh_rec": 12.0,
        "kvarh_del": 30.0,
        "kvarh_rec": 0.0,
        "kvah_del": 1300.0,
    }
    registers = [0] * (max(DEFAULT_REGISTER_MAP.values()) + 2)
    for field in MEASUREMENT_FIELDS:
        address = DEFAULT_REGISTER_MAP[field]
        registers[address:address + 2] = encode_float32(values[field])
    return registers


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: local machine only)")
    parser.add_argument("--port", type=int, default=1502)
    parser.add_argument("--unit-id", type=int, default=1)
    args = parser.parse_args()
    if not 1 <= args.unit_id <= 247:
        parser.error("--unit-id harus antara 1 dan 247")

    datastore = ModbusSlaveContext(
        hr=ModbusSequentialDataBlock(0, build_registers()),
        zero_mode=True,
    )
    context = ModbusServerContext(slaves={args.unit_id: datastore}, single=False)
    print(f"Modbus simulator listening on {args.host}:{args.port}, unit {args.unit_id}")
    StartTcpServer(context=context, address=(args.host, args.port))


if __name__ == "__main__":
    main()

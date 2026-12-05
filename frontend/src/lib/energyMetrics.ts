import { Activity, CheckCircle2, Gauge, Thermometer, Zap } from 'lucide-react'

export const ENERGY_METRICS = [
  { key: 'energy', label: 'Konsumsi Energi (kWh)', unit: 'kWh', Icon: Zap },
  { key: 'tegangan', label: 'Tegangan (V)', unit: 'V', Icon: Activity },
  { key: 'arus', label: 'Arus (A)', unit: 'A', Icon: Activity },
  { key: 'daya', label: 'Daya (W)', unit: 'W', Icon: Gauge },
  { key: 'frekuensi', label: 'Frekuensi (Hz)', unit: 'Hz', Icon: Activity },
  { key: 'power_factor', label: 'Power Factor', unit: '', Icon: Gauge },
  { key: 'temperatur', label: 'Temperatur (°C)', unit: '°C', Icon: Thermometer },
  { key: 'efisiensi', label: 'Efisiensi (%)', unit: '%', Icon: CheckCircle2 },
] as const

export type EnergyMetricKey = (typeof ENERGY_METRICS)[number]['key']

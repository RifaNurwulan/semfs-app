import { ArrowDown, ArrowUp, Download, Minus, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import type { ForecastPoint, HistoricalPoint } from '../../lib/api'
import { cn, downloadBlob } from '../../lib/utils'

interface ForecastTableProps {
  historical: HistoricalPoint[]
  forecast: ForecastPoint[]
  deviceId: string
  hours: number
}

type FilterMode = 'all' | 'forecast' | 'actual'

interface TableRowItem {
  id: string
  time: string
  dateObj: Date
  formattedTime: string
  type: 'actual' | 'forecast'
  actualKwh: number | null
  forecastKwh: number | null
  powerW: number | null
  confidence: number | null
  modelUsed?: string
  trend: {
    label: string
    type: 'up' | 'down' | 'neutral' | 'verified'
    pct: string | null
  }
}

export function ForecastTable({ historical, forecast, deviceId, hours }: ForecastTableProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all')

  const formatDateTimeStr = (d: Date) =>
    new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(d) + ' WIB'

  // Susun data tabel
  const tableData: TableRowItem[] = useMemo(() => {
    const rows: TableRowItem[] = []

    // 1. Tambahkan titik historis (diurutkan descending agar data terbaru paling atas, atau ascending)
    // Tampilkan urutan kronologis: historical lalu forecast
    let prevVal: number | null = null

    historical.forEach((h, idx) => {
      const d = new Date(h.time)
      let trendType: 'up' | 'down' | 'neutral' | 'verified' = 'verified'
      let pctStr: string | null = null

      if (prevVal !== null) {
        const diff = h.actual_kwh - prevVal
        const pct = (diff / prevVal) * 100
        if (Math.abs(pct) < 0.05) {
          trendType = 'neutral'
          pctStr = '0.0%'
        } else if (pct > 0) {
          trendType = 'up'
          pctStr = `+${pct.toFixed(2)}%`
        } else {
          trendType = 'down'
          pctStr = `${pct.toFixed(2)}%`
        }
      }
      prevVal = h.actual_kwh

      rows.push({
        id: `act-${idx}`,
        time: h.time,
        dateObj: d,
        formattedTime: formatDateTimeStr(d),
        type: 'actual',
        actualKwh: h.actual_kwh,
        forecastKwh: null,
        powerW: h.power_w ?? null,
        confidence: null,
        trend: {
          label: pctStr ? `${pctStr} ${trendType === 'up' ? 'Naik' : trendType === 'down' ? 'Turun' : 'Stabil'}` : 'Aktual Terbaca',
          type: trendType,
          pct: pctStr,
        },
      })
    })

    // 2. Tambahkan titik forecast
    forecast.forEach((f, idx) => {
      const d = new Date(f.time)
      let trendType: 'up' | 'down' | 'neutral' = 'neutral'
      let pctStr: string | null = null

      if (prevVal !== null) {
        const diff = f.predicted_kwh - prevVal
        const pct = (diff / prevVal) * 100
        if (Math.abs(pct) < 0.05) {
          trendType = 'neutral'
          pctStr = 'Stabil'
        } else if (pct > 0) {
          trendType = 'up'
          pctStr = `+${pct.toFixed(2)}% Naik`
        } else {
          trendType = 'down'
          pctStr = `${pct.toFixed(2)}% Turun`
        }
      } else {
        pctStr = 'Estimasi'
      }
      prevVal = f.predicted_kwh

      rows.push({
        id: `fc-${idx}`,
        time: f.time,
        dateObj: d,
        formattedTime: formatDateTimeStr(d),
        type: 'forecast',
        actualKwh: null,
        forecastKwh: f.predicted_kwh,
        powerW: null,
        confidence: f.confidence,
        modelUsed: f.model_used,
        trend: {
          label: pctStr,
          type: trendType,
          pct: pctStr,
        },
      })
    })

    return rows
  }, [historical, forecast])

  const filteredData = useMemo(() => {
    if (filterMode === 'forecast') return tableData.filter((r) => r.type === 'forecast')
    if (filterMode === 'actual') return tableData.filter((r) => r.type === 'actual')
    return tableData
  }, [tableData, filterMode])

  const exportCsv = () => {
    const headers = ['Waktu', 'Tipe', 'Nilai Aktual (kWh)', 'Nilai Prediksi (kWh)', 'Daya (W)', 'Confidence/Akurasi', 'Status Trend']
    const rows = filteredData.map((r) => [
      `"${r.formattedTime}"`,
      r.type === 'actual' ? 'Aktual' : 'Prediksi',
      r.actualKwh !== null ? r.actualKwh.toFixed(4) : '',
      r.forecastKwh !== null ? r.forecastKwh.toFixed(4) : '',
      r.powerW !== null ? Math.round(r.powerW) : '',
      r.confidence !== null ? `${(r.confidence * 100).toFixed(1)}%` : '100%',
      `"${r.trend.label}"`,
    ])

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
    downloadBlob(blob, `forecast_${deviceId}_${hours}h_${new Date().toISOString().slice(0, 10)}.csv`)
  }

  return (
    <Card className="overflow-hidden">
      {/* Table Header Controls */}
      <div className="flex flex-col gap-4 border-b border-gray-200 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-gray-900">Forecast Details</h2>
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700">
              {filteredData.length} Baris
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Detail data historis aktual dan proyeksi prediksi konsumsi energi dalam kWh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Tab Filter */}
          <div className="flex rounded-xl bg-gray-100 p-1 text-xs font-medium text-gray-600">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={cn(
                'rounded-lg px-2.5 py-1.5 transition',
                filterMode === 'all' ? 'bg-white font-semibold text-gray-900 shadow-xs' : 'hover:text-gray-900',
              )}
            >
              Semua ({tableData.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('forecast')}
              className={cn(
                'rounded-lg px-2.5 py-1.5 transition',
                filterMode === 'forecast' ? 'bg-white font-semibold text-blue-700 shadow-xs' : 'hover:text-gray-900',
              )}
            >
              Hanya Prediksi ({forecast.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('actual')}
              className={cn(
                'rounded-lg px-2.5 py-1.5 transition',
                filterMode === 'actual' ? 'bg-white font-semibold text-emerald-700 shadow-xs' : 'hover:text-gray-900',
              )}
            >
              Hanya Aktual ({historical.length})
            </button>
          </div>

          {/* Export CSV Button */}
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={filteredData.length === 0}
            className="text-xs"
          >
            <Download className="mr-1.5 size-3.5" aria-hidden />
            Ekspor CSV
          </Button>
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase text-gray-600">
            <tr>
              <th scope="col" className="px-5 py-3.5">
                Waktu
              </th>
              <th scope="col" className="px-5 py-3.5">
                Nilai Aktual
              </th>
              <th scope="col" className="px-5 py-3.5">
                Nilai Prediksi
              </th>
              <th scope="col" className="px-5 py-3.5">
                Status / Trend
              </th>
              <th scope="col" className="px-5 py-3.5">
                Akurasi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filteredData.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-sm text-gray-500">
                  Tidak ada data untuk filter yang dipilih.
                </td>
              </tr>
            ) : (
              filteredData.map((row) => {
                const isActual = row.type === 'actual'
                return (
                  <tr
                    key={row.id}
                    className={cn(
                      'transition-colors hover:bg-gray-50/80',
                      !isActual ? 'bg-blue-50/30' : undefined,
                    )}
                  >
                    {/* Waktu */}
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <div className="font-medium text-gray-900">{row.formattedTime}</div>
                      <div className="text-xs text-gray-400">
                        {isActual ? 'Data Riwayat (Sensor)' : 'Proyeksi Masa Depan'}
                      </div>
                    </td>

                    {/* Nilai Aktual */}
                    <td className="whitespace-nowrap px-5 py-3.5">
                      {row.actualKwh !== null ? (
                        <div>
                          <span className="font-bold text-emerald-700">{row.actualKwh.toFixed(4)} kWh</span>
                          {row.powerW !== null && (
                            <span className="ml-2 text-xs text-gray-500">({Math.round(row.powerW)} W)</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>

                    {/* Nilai Prediksi */}
                    <td className="whitespace-nowrap px-5 py-3.5">
                      {row.forecastKwh !== null ? (
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="size-3.5 text-blue-500" aria-hidden />
                          <span className="font-bold text-blue-700">{row.forecastKwh.toFixed(4)} kWh</span>
                        </div>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>

                    {/* Status / Trend */}
                    <td className="whitespace-nowrap px-5 py-3.5">
                      {isActual ? (
                        <Badge tone="green" className="text-xs">
                          Aktual (Sensor)
                        </Badge>
                      ) : row.trend.type === 'up' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800">
                          <ArrowUp className="size-3" aria-hidden />
                          {row.trend.label}
                        </span>
                      ) : row.trend.type === 'down' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-800">
                          <ArrowDown className="size-3" aria-hidden />
                          {row.trend.label}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">
                          <Minus className="size-3" aria-hidden />
                          {row.trend.label}
                        </span>
                      )}
                    </td>

                    {/* Akurasi */}
                    <td className="whitespace-nowrap px-5 py-3.5 text-xs text-gray-600">
                      {row.confidence !== null ? (
                        <span className="font-semibold text-blue-600">
                          {(row.confidence * 100).toFixed(1)}%
                        </span>
                      ) : (
                        <span className="font-medium text-emerald-600">100% (Terverifikasi)</span>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

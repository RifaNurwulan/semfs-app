import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/card'
import type { ForecastPoint, HistoricalPoint } from '../../lib/api'
import { cn } from '../../lib/utils'

interface ForecastChartProps {
  historical: HistoricalPoint[]
  forecast: ForecastPoint[]
  deviceLabel: string
  hours: number
}

interface ChartPoint {
  time: string
  dateObj: Date
  timeLabel: string
  fullLabel: string
  type: 'actual' | 'forecast'
  actualKwh: number | null
  forecastKwh: number | null
  powerW: number | null
  confidence: number | null
  x: number
  yActual: number | null
  yForecast: number | null
}

export function ForecastChart({ historical, forecast, deviceLabel, hours }: ForecastChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  // Format helper WIB
  const formatTimeStr = (d: Date) =>
    new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(d)

  const formatFullDateStr = (d: Date) =>
    new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(d) + ' WIB'

  // Chart dimensions
  const SVG_WIDTH = 840
  const SVG_HEIGHT = 340
  const MARGIN = { top: 35, right: 35, bottom: 45, left: 65 }
  const PLOT_WIDTH = SVG_WIDTH - MARGIN.left - MARGIN.right
  const PLOT_HEIGHT = SVG_HEIGHT - MARGIN.top - MARGIN.bottom

  const { points, yTicks, xTicks, actualPath, actualAreaPath, forecastPath, forecastAreaPath, transitionX } =
    useMemo(() => {
      // Kumpulkan seluruh data point
      const rawPoints: {
        time: string
        dateObj: Date
        timeLabel: string
        fullLabel: string
        type: 'actual' | 'forecast'
        actualKwh: number | null
        forecastKwh: number | null
        powerW: number | null
        confidence: number | null
      }[] = []

      for (const h of historical) {
        const d = new Date(h.time)
        rawPoints.push({
          time: h.time,
          dateObj: d,
          timeLabel: formatTimeStr(d),
          fullLabel: formatFullDateStr(d),
          type: 'actual',
          actualKwh: h.actual_kwh,
          forecastKwh: null,
          powerW: h.power_w ?? null,
          confidence: null,
        })
      }

      for (const f of forecast) {
        const d = new Date(f.time)
        rawPoints.push({
          time: f.time,
          dateObj: d,
          timeLabel: formatTimeStr(d),
          fullLabel: formatFullDateStr(d),
          type: 'forecast',
          actualKwh: null,
          forecastKwh: f.predicted_kwh,
          powerW: null,
          confidence: f.confidence,
        })
      }

      if (rawPoints.length === 0) {
        return {
          points: [],
          yTicks: [],
          xTicks: [],
          actualPath: '',
          actualAreaPath: '',
          forecastPath: '',
          forecastAreaPath: '',
          transitionX: null,
        }
      }

      // Hitung min dan max kWh
      const allValues: number[] = []
      rawPoints.forEach((p) => {
        if (p.actualKwh !== null) allValues.push(p.actualKwh)
        if (p.forecastKwh !== null) allValues.push(p.forecastKwh)
      })

      const rawMin = allValues.length ? Math.min(...allValues) : 0
      const rawMax = allValues.length ? Math.max(...allValues) : 10
      const range = rawMax - rawMin || 1
      const pad = range * 0.2

      const yMin = Math.max(0, Math.floor((rawMin - pad) * 10) / 10)
      const yMax = Math.ceil((rawMax + pad) * 10) / 10
      const ySpan = yMax - yMin || 1

      // Skala Y
      const getY = (val: number) => {
        const normalized = (val - yMin) / ySpan
        return MARGIN.top + PLOT_HEIGHT - normalized * PLOT_HEIGHT
      }

      // Skala X
      const count = rawPoints.length
      const getX = (idx: number) => {
        if (count <= 1) return MARGIN.left + PLOT_WIDTH / 2
        return MARGIN.left + (idx / (count - 1)) * PLOT_WIDTH
      }

      // Hitung koordinat tiap point
      const computedPoints: ChartPoint[] = rawPoints.map((p, idx) => ({
        ...p,
        x: getX(idx),
        yActual: p.actualKwh !== null ? getY(p.actualKwh) : null,
        yForecast: p.forecastKwh !== null ? getY(p.forecastKwh) : null,
      }))

      // Path untuk Aktual
      const actualPts = computedPoints.filter((p) => p.actualKwh !== null)
      let actPath = ''
      let actArea = ''
      const yBottom = MARGIN.top + PLOT_HEIGHT

      if (actualPts.length > 0) {
        actPath = `M ${actualPts[0].x} ${actualPts[0].yActual}`
        for (let i = 1; i < actualPts.length; i++) {
          actPath += ` L ${actualPts[i].x} ${actualPts[i].yActual}`
        }

        actArea = `M ${actualPts[0].x} ${yBottom} L ${actualPts[0].x} ${actualPts[0].yActual}`
        for (let i = 1; i < actualPts.length; i++) {
          actArea += ` L ${actualPts[i].x} ${actualPts[i].yActual}`
        }
        actArea += ` L ${actualPts[actualPts.length - 1].x} ${yBottom} Z`
      }

      // Path untuk Forecast (tersambung mulus dari titik aktual terakhir)
      const forecastPts = computedPoints.filter((p) => p.forecastKwh !== null)
      let fcastPath = ''
      let fcastArea = ''
      let transX: number | null = null

      if (forecastPts.length > 0) {
        const pivot = actualPts.length > 0 ? actualPts[actualPts.length - 1] : null
        if (pivot && pivot.yActual !== null) {
          transX = pivot.x
          fcastPath = `M ${pivot.x} ${pivot.yActual}`
          for (let i = 0; i < forecastPts.length; i++) {
            fcastPath += ` L ${forecastPts[i].x} ${forecastPts[i].yForecast}`
          }

          fcastArea = `M ${pivot.x} ${yBottom} L ${pivot.x} ${pivot.yActual}`
          for (let i = 0; i < forecastPts.length; i++) {
            fcastArea += ` L ${forecastPts[i].x} ${forecastPts[i].yForecast}`
          }
          fcastArea += ` L ${forecastPts[forecastPts.length - 1].x} ${yBottom} Z`
        } else {
          fcastPath = `M ${forecastPts[0].x} ${forecastPts[0].yForecast}`
          for (let i = 1; i < forecastPts.length; i++) {
            fcastPath += ` L ${forecastPts[i].x} ${forecastPts[i].yForecast}`
          }

          fcastArea = `M ${forecastPts[0].x} ${yBottom} L ${forecastPts[0].x} ${forecastPts[0].yForecast}`
          for (let i = 1; i < forecastPts.length; i++) {
            fcastArea += ` L ${forecastPts[i].x} ${forecastPts[i].yForecast}`
          }
          fcastArea += ` L ${forecastPts[forecastPts.length - 1].x} ${yBottom} Z`
        }
      }

      // 5 Y-Ticks
      const numYTicks = 5
      const computedYTicks: { val: number; y: number; label: string }[] = []
      for (let i = 0; i <= numYTicks; i++) {
        const val = yMin + (i / numYTicks) * ySpan
        computedYTicks.push({
          val,
          y: getY(val),
          label: `${val.toFixed(2)} kWh`,
        })
      }

      // X-Ticks terpilih (sekitar 5-7 label agar tidak padat)
      const step = Math.max(1, Math.ceil(count / 7))
      const computedXTicks: { idx: number; x: number; label: string }[] = []
      for (let i = 0; i < count; i += step) {
        computedXTicks.push({
          idx: i,
          x: computedPoints[i].x,
          label: computedPoints[i].timeLabel,
        })
      }
      // Pastikan label titik terakhir muncul
      if (count > 0 && computedXTicks[computedXTicks.length - 1].idx !== count - 1) {
        computedXTicks.push({
          idx: count - 1,
          x: computedPoints[count - 1].x,
          label: computedPoints[count - 1].timeLabel,
        })
      }

      return {
        points: computedPoints,
        yTicks: computedYTicks,
        xTicks: computedXTicks,
        actualPath: actPath,
        actualAreaPath: actArea,
        forecastPath: fcastPath,
        forecastAreaPath: fcastArea,
        transitionX: transX,
      }
    }, [historical, forecast])

  const activePoint = hoveredIndex !== null && points[hoveredIndex] ? points[hoveredIndex] : null

  return (
    <Card className="relative overflow-hidden p-5 sm:p-6">
      {/* Header Grafik & Legend */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Perbandingan Energi Aktual &amp; Prediksi</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Perangkat <span className="font-medium text-gray-700">{deviceLabel}</span> &bull; Horizon {hours} Jam ke depan (satuan kWh)
          </p>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1">
              <span className="h-1 w-4 rounded-full bg-emerald-500" />
              <span className="size-2 rounded-full bg-emerald-500" />
            </span>
            <span className="text-gray-700">Actual Energy (kWh)</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1">
              <span className="h-1 w-4 border-b-2 border-dashed border-blue-600" />
              <span className="size-2 rounded-full border-2 border-blue-600 bg-white" />
            </span>
            <span className="text-gray-700">Forecast Energy (kWh)</span>
          </div>

          {transitionX !== null && (
            <div className="flex items-center gap-1.5 text-gray-500">
              <span className="h-3 w-0 border-r-2 border-dashed border-gray-400" />
              <span>Batas Prediksi</span>
            </div>
          )}
        </div>
      </div>

      {/* SVG Canvas Area */}
      <div className="relative mt-6 select-none">
        {points.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl bg-gray-50 text-gray-500">
            <p className="text-sm font-medium">Tidak ada data untuk ditampilkan</p>
            <p className="text-xs text-gray-400">Pastikan device aktif dan memiliki riwayat pembacaan.</p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="h-auto w-full min-w-[620px]"
              onMouseLeave={() => setHoveredIndex(null)}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                const mouseX = ((e.clientX - rect.left) / rect.width) * SVG_WIDTH
                // Cari titik terdekat
                let closestIdx = 0
                let minDist = Math.abs(points[0].x - mouseX)
                for (let i = 1; i < points.length; i++) {
                  const d = Math.abs(points[i].x - mouseX)
                  if (d < minDist) {
                    minDist = d
                    closestIdx = i
                  }
                }
                setHoveredIndex(closestIdx)
              }}
            >
              <defs>
                {/* Gradient Aktual (Emerald) */}
                <linearGradient id="actualGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                </linearGradient>

                {/* Gradient Forecast (Blue) */}
                <linearGradient id="forecastGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Grid Horizontal & Label Sumbu Y */}
              {yTicks.map((tick, i) => (
                <g key={i}>
                  <line
                    x1={MARGIN.left}
                    y1={tick.y}
                    x2={MARGIN.left + PLOT_WIDTH}
                    y2={tick.y}
                    stroke="#e5e7eb"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <text
                    x={MARGIN.left - 10}
                    y={tick.y + 3.5}
                    textAnchor="end"
                    fill="#6b7280"
                    fontSize="11"
                    fontFamily="inherit"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Garis Batas Transisi Aktual -> Prediksi */}
              {transitionX !== null && (
                <g>
                  <line
                    x1={transitionX}
                    y1={MARGIN.top}
                    x2={transitionX}
                    y2={MARGIN.top + PLOT_HEIGHT}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                  <text
                    x={transitionX}
                    y={MARGIN.top - 12}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="10"
                    fontWeight="600"
                    letterSpacing="0.5"
                  >
                    MULAI PREDIKSI &rarr;
                  </text>
                </g>
              )}

              {/* Area Fill */}
              {actualAreaPath && <path d={actualAreaPath} fill="url(#actualGradient)" />}
              {forecastAreaPath && <path d={forecastAreaPath} fill="url(#forecastGradient)" />}

              {/* Garis Aktual */}
              {actualPath && (
                <path
                  d={actualPath}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Garis Prediksi */}
              {forecastPath && (
                <path
                  d={forecastPath}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="3"
                  strokeDasharray="6 5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Titik-titik data (Dots) */}
              {points.map((pt, idx) => {
                const isActual = pt.type === 'actual'
                const py = isActual ? pt.yActual : pt.yForecast
                if (py === null) return null
                const isHovered = hoveredIndex === idx

                return (
                  <circle
                    key={idx}
                    cx={pt.x}
                    cy={py}
                    r={isHovered ? 6 : 3.5}
                    fill={isActual ? '#10b981' : '#ffffff'}
                    stroke={isActual ? '#ffffff' : '#2563eb'}
                    strokeWidth={isHovered ? 2.5 : 2}
                    className="transition-all duration-150"
                  />
                )
              })}

              {/* Cursor hover vertikal line */}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={MARGIN.top}
                  x2={activePoint.x}
                  y2={MARGIN.top + PLOT_HEIGHT}
                  stroke="#3b82f6"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
              )}

              {/* Sumbu X Ticks & Label Waktu */}
              {xTicks.map((tick, i) => (
                <g key={i}>
                  <line
                    x1={tick.x}
                    y1={MARGIN.top + PLOT_HEIGHT}
                    x2={tick.x}
                    y2={MARGIN.top + PLOT_HEIGHT + 6}
                    stroke="#9ca3af"
                    strokeWidth="1"
                  />
                  <text
                    x={tick.x}
                    y={MARGIN.top + PLOT_HEIGHT + 20}
                    textAnchor="middle"
                    fill="#6b7280"
                    fontSize="11"
                    fontFamily="inherit"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Label Sumbu X & Y */}
              <text
                x={MARGIN.left + PLOT_WIDTH / 2}
                y={SVG_HEIGHT - 6}
                textAnchor="middle"
                fill="#9ca3af"
                fontSize="10"
                fontWeight="500"
              >
                Waktu (WIB)
              </text>
            </svg>

            {/* Hover Tooltip Popup (HTML Overlay) */}
            {activePoint && (
              <div
                className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl border border-gray-200 bg-white/95 p-3 shadow-xl backdrop-blur-md transition-all duration-75"
                style={{
                  left: `${(activePoint.x / SVG_WIDTH) * 100}%`,
                  top: `${Math.max(10, ((activePoint.yActual ?? activePoint.yForecast ?? 100) / SVG_HEIGHT) * 100 - 4)}%`,
                }}
              >
                <div className="flex items-center gap-2 border-b border-gray-100 pb-1.5 text-xs">
                  <span
                    className={cn(
                      'size-2 rounded-full',
                      activePoint.type === 'actual' ? 'bg-emerald-500' : 'bg-blue-600',
                    )}
                  />
                  <span className="font-semibold text-gray-900">
                    {activePoint.type === 'actual' ? 'Energi Aktual' : 'Prediksi Energi'}
                  </span>
                  <span className="text-gray-500">&bull; {activePoint.fullLabel}</span>
                </div>

                <div className="mt-2 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-gray-500">Konsumsi:</span>
                    <span className="font-bold text-gray-900">
                      {activePoint.actualKwh !== null
                        ? `${activePoint.actualKwh.toFixed(4)} kWh`
                        : `${activePoint.forecastKwh?.toFixed(4)} kWh`}
                    </span>
                  </div>

                  {activePoint.powerW !== null && (
                    <div className="flex items-center justify-between gap-4 text-emerald-600">
                      <span>Daya Rata-rata:</span>
                      <span className="font-semibold">{Math.round(activePoint.powerW).toLocaleString()} W</span>
                    </div>
                  )}

                  {activePoint.confidence !== null && (
                    <div className="flex items-center justify-between gap-4 text-blue-600">
                      <span>Akurasi / Confidence:</span>
                      <span className="font-semibold">{(activePoint.confidence * 100).toFixed(1)}%</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

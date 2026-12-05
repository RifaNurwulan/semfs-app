import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/card'
import type { ForecastResponse } from '../../lib/api'
import { useTranslation } from '../../lib/i18n'

interface ForecastChartProps {
  actual: ForecastResponse['actual']
  predictions: ForecastResponse['predictions']
  deviceLabel: string
  metricLabel: string
  unit: string
  horizonLabel: string
}

interface ChartPoint {
  time: number
  x: number
  y: number
  value: number
  type: 'actual' | 'forecast'
  confidence: number | null
}

const WIDTH = 840
const HEIGHT = 340
const MARGIN = { top: 36, right: 24, bottom: 46, left: 76 }
const PLOT_WIDTH = WIDTH - MARGIN.left - MARGIN.right
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom

function linePath(points: ChartPoint[]) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
}

function areaPath(points: ChartPoint[], baseline: number) {
  if (!points.length) return ''
  return `${linePath(points)} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`
}

export function ForecastChart({
  actual,
  predictions,
  deviceLabel,
  metricLabel,
  unit,
  horizonLabel,
}: ForecastChartProps) {
  const { t, language } = useTranslation()
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  const chart = useMemo(() => {
    const raw: Array<Omit<ChartPoint, 'x' | 'y'>> = [
      ...actual.map((point) => ({
        time: new Date(point.time).getTime(),
        value: point.value,
        type: 'actual' as const,
        confidence: null,
      })),
      ...predictions.map((point) => ({
        time: new Date(point.forecast_time).getTime(),
        value: point.predicted_value,
        type: 'forecast' as const,
        confidence: point.confidence,
      })),
    ].filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
      .sort((a, b) => a.time - b.time || (a.type === b.type ? 0 : a.type === 'actual' ? -1 : 1))

    if (!raw.length) {
      return {
        points: [] as ChartPoint[],
        actualPath: '',
        actualAreaPath: '',
        forecastPath: '',
        forecastAreaPath: '',
        yTicks: [] as Array<{ y: number; label: string }>,
        xTicks: [] as Array<{ x: number; label: string }>,
        transitionX: null as number | null,
        baseline: MARGIN.top + PLOT_HEIGHT,
      }
    }

    const values = raw.map((point) => point.value)
    const dataMin = Math.min(...values)
    const dataMax = Math.max(...values)
    const range = dataMax - dataMin
    const padding = range > 0 ? range * 0.12 : Math.max(Math.abs(dataMax) * 0.08, 1)
    const min = dataMin - padding
    const max = dataMax + padding
    const span = max - min || 1
    const firstTime = raw[0].time
    const timeSpan = raw[raw.length - 1].time - firstTime
    const baseline = MARGIN.top + PLOT_HEIGHT
    const xFor = (time: number) => timeSpan > 0
      ? MARGIN.left + ((time - firstTime) / timeSpan) * PLOT_WIDTH
      : MARGIN.left + PLOT_WIDTH / 2
    const yFor = (value: number) => MARGIN.top + PLOT_HEIGHT - ((value - min) / span) * PLOT_HEIGHT
    const points = raw.map((point) => ({
      ...point,
      x: xFor(point.time),
      y: yFor(point.value),
    }))
    const actualPoints = points.filter((point) => point.type === 'actual')
    const forecastPoints = points.filter((point) => point.type === 'forecast')
    const forecastLinePoints = actualPoints.length
      ? [actualPoints[actualPoints.length - 1], ...forecastPoints]
      : forecastPoints
    const locale = language === 'en' ? 'en-US' : 'id-ID'
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
    const yTicks = Array.from({ length: 5 }, (_, index) => {
      const value = max - index * (span / 4)
      return { y: yFor(value), label: `${number.format(value)}${unit ? ` ${unit}` : ''}` }
    })
    const dateFormat = new Intl.DateTimeFormat(locale, timeSpan > 24 * 60 * 60 * 1000
      ? { day: '2-digit', month: 'short', timeZone: 'Asia/Jakarta' }
      : { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
    const xTicks = Array.from({ length: 6 }, (_, index) => {
      const time = firstTime + (timeSpan * index) / 5
      return { x: xFor(time), label: dateFormat.format(new Date(time)) }
    })

    return {
      points,
      actualPath: linePath(actualPoints),
      actualAreaPath: areaPath(actualPoints, baseline),
      forecastPath: linePath(forecastLinePoints),
      forecastAreaPath: areaPath(forecastLinePoints, baseline),
      yTicks,
      xTicks,
      transitionX: actualPoints.length && forecastPoints.length
        ? actualPoints[actualPoints.length - 1].x
        : null,
      baseline,
    }
  }, [actual, predictions, language, unit])

  const activePoint = hoveredIndex === null ? null : chart.points[hoveredIndex] ?? null
  const locale = language === 'en' ? 'en-US' : 'id-ID'

  return (
    <Card className="min-w-0 overflow-hidden p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">{t('Data Aktual vs Forecast')}</h2>
          <p className="mt-1 text-xs text-slate-500">
            {deviceLabel} · {t(metricLabel)} · {t('Horizon')} {horizonLabel}
          </p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
            {t('Aktual')} {unit && `(${unit})`}
          </span>
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-blue-600" aria-hidden />
            {t('Forecast')} {unit && `(${unit})`}
          </span>
        </div>
      </div>

      {chart.points.length === 0 ? (
        <p className="mt-5 rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">
          {t('Belum ada data aktual atau forecast untuk parameter ini.')}
        </p>
      ) : (
        <div className="relative mt-4 overflow-x-auto">
          <div className="relative min-w-[640px]">
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="block h-auto w-full"
              role="img"
              aria-label={t('Grafik data aktual dan forecast')}
              onPointerLeave={() => setHoveredIndex(null)}
              onPointerMove={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                const mouseX = ((event.clientX - rect.left) / rect.width) * WIDTH
                let nearest = 0
                let distance = Math.abs(chart.points[0].x - mouseX)
                for (let index = 1; index < chart.points.length; index += 1) {
                  const nextDistance = Math.abs(chart.points[index].x - mouseX)
                  if (nextDistance < distance) {
                    nearest = index
                    distance = nextDistance
                  }
                }
                setHoveredIndex(nearest)
              }}
            >
              <defs>
                <linearGradient id="forecastActualFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="forecastFutureFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
                </linearGradient>
              </defs>
              {chart.yTicks.map((tick) => (
                <g key={`${tick.y}-${tick.label}`}>
                  <line
                    x1={MARGIN.left}
                    x2={WIDTH - MARGIN.right}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#cbd5e1"
                    strokeDasharray="3 5"
                  />
                  <text x={MARGIN.left - 10} y={tick.y + 4} textAnchor="end" fill="#64748b" fontSize="10">
                    {tick.label}
                  </text>
                </g>
              ))}
              {chart.transitionX !== null && (
                <line
                  x1={chart.transitionX}
                  x2={chart.transitionX}
                  y1={MARGIN.top}
                  y2={chart.baseline}
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                />
              )}
              {chart.actualAreaPath && <path d={chart.actualAreaPath} fill="url(#forecastActualFill)" />}
              {chart.forecastAreaPath && <path d={chart.forecastAreaPath} fill="url(#forecastFutureFill)" />}
              {chart.actualPath && <path d={chart.actualPath} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
              {chart.forecastPath && <path d={chart.forecastPath} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeDasharray="6 5" strokeLinecap="round" strokeLinejoin="round" />}
              {chart.xTicks.map((tick, index) => (
                <g key={`${tick.x}-${index}`}>
                  <line x1={tick.x} x2={tick.x} y1={chart.baseline} y2={chart.baseline + 5} stroke="#94a3b8" />
                  <text x={tick.x} y={chart.baseline + 20} textAnchor="middle" fill="#64748b" fontSize="10">
                    {tick.label}
                  </text>
                </g>
              ))}
              {chart.points.map((point, index) => (
                <circle
                  key={`${point.type}-${point.time}`}
                  cx={point.x}
                  cy={point.y}
                  r={hoveredIndex === index ? 5 : 2}
                  fill={point.type === 'actual' ? '#10b981' : '#fff'}
                  stroke={point.type === 'actual' ? '#10b981' : '#2563eb'}
                  strokeWidth="2"
                />
              ))}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  x2={activePoint.x}
                  y1={MARGIN.top}
                  y2={chart.baseline}
                  stroke="#64748b"
                  strokeDasharray="3 4"
                />
              )}
            </svg>
            {activePoint && (
              <div
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-200 bg-white/95 p-2.5 text-xs shadow-lg"
                style={{
                  left: `${Math.min(84, Math.max(16, (activePoint.x / WIDTH) * 100))}%`,
                  top: `${Math.max(8, (activePoint.y / HEIGHT) * 100 - 2)}%`,
                }}
              >
                <p className="font-medium text-slate-700">
                  {activePoint.type === 'actual' ? t('Nilai Aktual') : t('Nilai Forecast')}
                  {' · '}
                  {new Intl.DateTimeFormat(locale, {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Jakarta',
                  }).format(new Date(activePoint.time))}
                  {' WIB'}
                </p>
                <p className="mt-1 font-semibold text-slate-900">
                  {new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(activePoint.value)} {unit}
                </p>
                {activePoint.confidence !== null && (
                  <p className="mt-1 text-blue-700">
                    {t('Confidence')}: {(activePoint.confidence * 100).toFixed(1)}%
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

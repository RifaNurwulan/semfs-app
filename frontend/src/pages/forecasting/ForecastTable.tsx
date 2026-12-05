import { useMemo, useState } from 'react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { TABLE_PAGE_SIZE, TablePagination } from '../../components/ui/table-pagination'
import type { ForecastResponse } from '../../lib/api'
import { useTranslation } from '../../lib/i18n'
import { downloadBlob } from '../../lib/utils'

interface ForecastTableProps {
  actual: ForecastResponse['actual']
  predictions: ForecastResponse['predictions']
  deviceId: string
  metricLabel: string
  unit: string
}

type FilterMode = 'all' | 'forecast' | 'actual'

function csvCell(value: string | number) {
  return `"${String(value).replaceAll('"', '""')}"`
}

export function ForecastTable({ actual, predictions, deviceId, metricLabel, unit }: ForecastTableProps) {
  const { t, language } = useTranslation()
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [pageState, setPageState] = useState({ actual, predictions, page: 1 })
  const page = pageState.actual === actual && pageState.predictions === predictions ? pageState.page : 1
  const setPage = (nextPage: number) => setPageState({ actual, predictions, page: nextPage })

  const rows = useMemo(() => {
    const chronologicalRows = [
      ...actual.map((point) => ({
        id: `actual-${point.time}`,
        time: point.time,
        timestamp: new Date(point.time).getTime(),
        type: 'actual' as const,
        value: point.value,
        confidence: null,
        model: null,
      })),
      ...predictions.map((point) => ({
        id: `forecast-${point.forecast_time}`,
        time: point.forecast_time,
        timestamp: new Date(point.forecast_time).getTime(),
        type: 'forecast' as const,
        value: point.predicted_value,
        confidence: point.confidence,
        model: point.model_used,
      })),
    ].filter((row) => Number.isFinite(row.timestamp) && Number.isFinite(row.value))
      .sort((a, b) => a.timestamp - b.timestamp)

    return chronologicalRows.map((row, index) => {
      const previous = chronologicalRows[index - 1]
      const rawTrend = !previous
        ? null
        : previous.value === 0
          ? row.value === 0 ? 0 : null
          : ((row.value - previous.value) / Math.abs(previous.value)) * 100

      return { ...row, trend: rawTrend !== null && Number.isFinite(rawTrend) ? rawTrend : null }
    }).reverse()
  }, [actual, predictions])

  const filteredRows = rows.filter((row) => filterMode === 'all' || row.type === filterMode)
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / TABLE_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visibleRows = filteredRows.slice((currentPage - 1) * TABLE_PAGE_SIZE, currentPage * TABLE_PAGE_SIZE)
  const locale = language === 'en' ? 'en-US' : 'id-ID'
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })
  const numberFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  const trendLabel = (trend: number | null) => {
    if (trend === null) return '—'
    if (trend === 0) return `0.0% ${t('Stabil')}`
    return `${trend > 0 ? '+' : ''}${trend.toFixed(1)}% ${t(trend > 0 ? 'Naik' : 'Turun')}`
  }

  function exportCsv() {
    const header = [t('Waktu'), t('Jenis Data'), t(metricLabel), t('Tren'), t('Confidence'), t('Model')]
    const csvRows = filteredRows.map((row) => [
      dateFormatter.format(new Date(row.time)) + ' WIB',
      t(row.type === 'actual' ? 'Aktual' : 'Forecast'),
      numberFormatter.format(row.value) + (unit ? ` ${unit}` : ''),
      trendLabel(row.trend),
      row.confidence === null ? '' : `${(row.confidence * 100).toFixed(1)}%`,
      row.model ?? '',
    ])
    const content = `\uFEFF${[header, ...csvRows].map((line) => line.map(csvCell).join(',')).join('\r\n')}`
    downloadBlob(
      new Blob([content], { type: 'text/csv;charset=utf-8' }),
      `forecast-${deviceId}-${new Date().toISOString().slice(0, 10)}.csv`,
    )
  }

  const filters: Array<{ value: FilterMode; label: string; count: number }> = [
    { value: 'all', label: 'Semua', count: rows.length },
    { value: 'forecast', label: 'Forecast', count: predictions.length },
    { value: 'actual', label: 'Aktual', count: actual.length },
  ]

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h2 className="font-semibold text-slate-900">{t('Rincian Forecast')}</h2>
          <p className="mt-1 text-xs text-slate-500">{t(metricLabel)} · {filteredRows.length} {t('titik data')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-slate-100 p-1" role="group" aria-label={t('Filter data forecast')}>
            {filters.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={filterMode === filter.value}
                onClick={() => {
                  setFilterMode(filter.value)
                  setPage(1)
                }}
                className={`rounded-md px-2.5 py-1.5 text-xs transition ${
                  filterMode === filter.value
                    ? 'bg-white font-medium text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(filter.label)} ({filter.count})
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!filteredRows.length}>
            {t('Ekspor CSV')}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-4 py-3">{t('Waktu')}</th>
              <th className="px-4 py-3">{t('Jenis Data')}</th>
              <th className="px-4 py-3">{t(metricLabel)}</th>
              <th className="px-4 py-3">{t('Tren')}</th>
              <th className="px-4 py-3">{t('Confidence')}</th>
              <th className="px-4 py-3">{t('Model')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                  {t('Belum ada data aktual atau forecast untuk parameter ini.')}
                </td>
              </tr>
            ) : visibleRows.map((row) => (
              <tr key={row.id} className={row.type === 'forecast' ? 'bg-blue-50/30' : undefined}>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                  {dateFormatter.format(new Date(row.time))} WIB
                </td>
                <td className="px-4 py-3">
                  <Badge tone={row.type === 'actual' ? 'green' : 'blue'}>
                    {t(row.type === 'actual' ? 'Aktual' : 'Forecast')}
                  </Badge>
                </td>
                <td className={`whitespace-nowrap px-4 py-3 font-medium ${row.type === 'actual' ? 'text-emerald-700' : 'text-blue-700'}`}>
                  {numberFormatter.format(row.value)}{unit ? ` ${unit}` : ''}
                </td>
                <td className={`whitespace-nowrap px-4 py-3 text-xs ${row.trend === null ? 'text-slate-400' : row.trend > 0 ? 'text-emerald-700' : row.trend < 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                  {trendLabel(row.trend)}
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  {row.confidence === null ? '—' : `${(row.confidence * 100).toFixed(1)}%`}
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">{row.model ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <TablePagination page={currentPage} pageCount={pageCount} onPageChange={setPage} />
    </Card>
  )
}

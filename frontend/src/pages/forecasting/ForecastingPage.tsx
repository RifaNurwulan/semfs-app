import { Clock, Cpu, RefreshCw, TrendingUp } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { getToken } from '../../auth/tokenStorage'
import { PageHeader } from '../../components/layout/PageHeader'
import { Alert } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { api, type ForecastPoint, type ForecastResponse, type ForecastSummary, type HistoricalPoint } from '../../lib/api'
import { useDevices } from '../../lib/useDevices'
import { cn } from '../../lib/utils'
import { ForecastChart } from './ForecastChart'
import { ForecastStats } from './ForecastStats'
import { ForecastTable } from './ForecastTable'

const PERIOD_OPTIONS = [
  { value: 6, label: '6 Jam' },
  { value: 12, label: '12 Jam' },
  { value: 24, label: '24 Jam' },
] as const

export default function ForecastingPage() {
  const { devices, error: devicesError } = useDevices()
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  const [hours, setHours] = useState<number>(6)
  const [forecastData, setForecastData] = useState<ForecastResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const activeDeviceId = selectedDeviceId || devices?.[0]?.device_id || ''

  // Muat data forecast
  const loadForecast = useCallback(
    async (deviceId: string, horizon: number, isRefresh = false) => {
      const token = getToken()
      if (!token) {
        setError('Sesi autentikasi telah berakhir. Silakan login kembali.')
        return
      }

      if (isRefresh) setRefreshing(true)
      else setLoading(true)
      setError(null)

      try {
        const res = await api.forecast(token, deviceId, horizon, 'energy')
        setForecastData(res)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat data peramalan energi.')
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [],
  )

  // Fetch data saat deviceId atau hours berubah
  useEffect(() => {
    if (!activeDeviceId) return
    const timer = window.setTimeout(() => void loadForecast(activeDeviceId, hours), 0)
    return () => window.clearTimeout(timer)
  }, [activeDeviceId, hours, loadForecast])

  const selectedDevice = devices?.find((d) => d.device_id === activeDeviceId)
  const deviceDisplayName = selectedDevice
    ? `${selectedDevice.device_name || selectedDevice.device_id} (${selectedDevice.device_id})`
    : activeDeviceId || 'Pilih Device'
  const actual = forecastData?.actual ?? []
  const predictions = forecastData?.predictions ?? []
  const historical: HistoricalPoint[] = actual.map((point) => ({
    time: point.time,
    actual_kwh: point.value,
  }))
  const forecastPoints: ForecastPoint[] = predictions.map((point) => ({
    time: point.forecast_time,
    predicted_kwh: point.predicted_value,
    confidence: point.confidence ?? 0,
    model_used: point.model_used,
  }))
  const actualTotal = historical.reduce((total, point) => total + point.actual_kwh, 0)
  const forecastTotal = forecastPoints.reduce((total, point) => total + point.predicted_kwh, 0)
  const summary: ForecastSummary = {
    total_actual_kwh: actualTotal,
    avg_actual_kwh: historical.length ? actualTotal / historical.length : 0,
    total_predicted_kwh: forecastTotal,
    avg_predicted_kwh: forecastPoints.length ? forecastTotal / forecastPoints.length : 0,
    avg_confidence: forecastPoints.length
      ? forecastPoints.reduce((total, point) => total + point.confidence, 0) / forecastPoints.length
      : 0,
  }

  return (
    <div className="min-h-screen bg-gray-50/50 pb-16">
      {/* Page Header dengan judul, deskripsi singkat, tombol kembali ke Dashboard, dan ikon */}
      <PageHeader
        icon={TrendingUp}
        iconClassName="bg-blue-600"
        title="Energy Forecasting"
        subtitle="Prediksi konsumsi energi berdasarkan data historis"
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {/* Error Banners */}
        {(error || devicesError) && (
          <Alert variant="error">
            <p className="font-semibold">Terjadi Kendala</p>
            <p className="text-xs">{error || devicesError}</p>
          </Alert>
        )}

        {/* Kontrol Utama: Pilihan Device & Pilihan Periode (6 jam, 12 jam, 24 jam) */}
        <Card className="p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            {/* Pilihan Power Meter / Device */}
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
              <label htmlFor="device-select" className="flex items-center gap-2 text-sm font-semibold text-gray-700 whitespace-nowrap">
                <Cpu className="size-4 text-blue-600" aria-hidden />
                Power Meter:
              </label>
              <div className="relative w-full max-w-md">
                <select
                  id="device-select"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm font-medium text-gray-900 shadow-xs transition hover:border-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-hidden"
                >
                  {devices && devices.length > 0 ? (
                    devices.map((d) => (
                      <option key={d.device_id} value={d.device_id}>
                        {d.device_name ? `${d.device_name} (${d.device_id})` : d.device_id} &bull; {d.location || d.ip_address} &bull; [{d.status}]
                      </option>
                    ))
                  ) : (
                    <option value="">Memuat perangkat...</option>
                  )}
                </select>
              </div>
            </div>

            {/* Pilihan Periode Forecast: 6 jam, 12 jam, 24 jam */}
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500">
                <Clock className="size-3.5" aria-hidden />
                Periode:
              </span>
              <div className="flex rounded-xl bg-gray-100 p-1">
                {PERIOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setHours(opt.value)}
                    className={cn(
                      'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition',
                      hours === opt.value
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-gray-600 hover:text-gray-900',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Tombol Hitung Ulang / Segarkan Data */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadForecast(selectedDeviceId, hours, true)}
                loading={refreshing}
                disabled={loading || !selectedDeviceId}
                className="text-xs"
              >
                <RefreshCw className={cn('mr-1.5 size-3.5', refreshing && 'animate-spin')} aria-hidden />
                Hitung Ulang
              </Button>
            </div>
          </div>
        </Card>

        {/* Notifikasi Data Historis Tidak Cukup */}
        {forecastData && !forecastData.actual.length && (
          <Alert variant="warning">
            <p className="font-semibold text-amber-900">Data Historis Belum Cukup</p>
            <p className="mt-1 text-xs text-amber-800">
              Belum ada data aktual yang dapat digunakan untuk menampilkan forecast.
            </p>
          </Alert>
        )}

        {/* 1. Card Informasi Ringkasan (Current Energy, Predicted Energy, Forecast Accuracy, Estimated Peak) */}
        <ForecastStats
          historical={historical}
          forecast={forecastPoints}
          summary={summary}
          hours={hours}
          modelUsed={forecastData?.model_used ?? undefined}
        />

        {/* 2. Grafik Line Chart Perbandingan Actual vs Forecast */}
        <ForecastChart
          actual={actual}
          predictions={predictions}
          deviceLabel={deviceDisplayName}
          metricLabel="Energi"
          unit="kWh"
          horizonLabel={`${hours} jam`}
        />

        {/* 3. Tabel Forecast Details (Waktu, Nilai Aktual, Nilai Prediksi, Status/Trend) */}
        <ForecastTable
          actual={actual}
          predictions={predictions}
          deviceId={selectedDeviceId}
          metricLabel="Energi"
          unit="kWh"
        />
      </main>
    </div>
  )
}

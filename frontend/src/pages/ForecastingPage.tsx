import { Activity, ArrowDownRight, ArrowUpRight, CalendarDays, CheckCircle2, Clock3, Cpu, TrendingUp } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useUser } from '../auth/auth-context'
import { getToken } from '../auth/tokenStorage'
import { PageHeader } from '../components/layout/PageHeader'
import { Alert } from '../components/ui/alert'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { api, type ForecastResponse, type TrainingStatus } from '../lib/api'
import { ENERGY_METRICS, type EnergyMetricKey } from '../lib/energyMetrics'
import { useTranslation } from '../lib/i18n'
import { useDevices } from '../lib/useDevices'
import { cn } from '../lib/utils'
import { ForecastChart } from './forecasting/ForecastChart'
import { ForecastTable } from './forecasting/ForecastTable'

const HORIZONS = [
  { hours: 168, label: '7 Hari ke Depan' },
  { hours: 336, label: '14 Hari ke Depan' },
  { hours: 720, label: '30 Hari ke Depan' },
] as const

export default function ForecastingPage() {
  const { t, language } = useTranslation()
  const user = useUser()
  const { devices } = useDevices()
  const deviceList = useMemo(() => devices ?? [], [devices])
  const [deviceId, setDeviceId] = useState('')
  const activeDeviceId = deviceId || deviceList[0]?.device_id || ''
  const [horizon, setHorizon] = useState(168)
  const [metric, setMetric] = useState<EnergyMetricKey>('energy')
  const [forecast, setForecast] = useState<ForecastResponse | null>(null)
  const [training, setTraining] = useState<TrainingStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [simulatedOff, setSimulatedOff] = useState<string[]>([])
  const [simulation, setSimulation] = useState<Awaited<ReturnType<typeof api.simulateEfficiency>> | null>(null)

  const reload = useCallback(async () => {
    const token = getToken()
    if (!token || !activeDeviceId) {
      setForecast(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      setForecast(await api.forecast(token, activeDeviceId, horizon, metric))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t('Gagal memuat hasil forecasting.'))
    } finally {
      setLoading(false)
    }
  }, [activeDeviceId, horizon, metric, t])

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0)
    return () => window.clearTimeout(timer)
  }, [reload])

  useEffect(() => {
    const token = getToken()
    if (!token || !simulatedOff.length) {
      const timer = window.setTimeout(() => setSimulation(null), 0)
      return () => window.clearTimeout(timer)
    }
    let active = true
    void api.simulateEfficiency(token, simulatedOff)
      .then((result) => { if (active) setSimulation(result) })
      .catch(() => { if (active) setSimulation(null) })
    return () => { active = false }
  }, [simulatedOff])

  useEffect(() => {
    if (!activeDeviceId || !['queued', 'running'].includes(training?.status ?? '')) return
    const token = getToken()
    if (!token) return
    const interval = window.setInterval(() => {
      void api.forecastTrainingStatus(token, activeDeviceId, metric).then((status) => {
        setTraining(status)
        if (status.status === 'completed') void reload()
        if (status.status === 'failed') setError(t(status.error || 'Training gagal. Periksa konfigurasi database dan log backend, lalu coba lagi.'))
      }).catch((err: unknown) => {
        setError(err instanceof Error ? t(err.message) : t('Gagal memeriksa status training.'))
      })
    }, 2000)
    return () => window.clearInterval(interval)
  }, [activeDeviceId, metric, reload, t, training?.status])

  const chart = useMemo(() => {
    const actual = forecast?.actual ?? []
    const predictions = forecast?.predictions ?? []
    const weekdayNames = language === 'en'
      ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
    const weekdayIndex = (time: string) => {
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(time))
      return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday)
    }
    const dateKey = (time: string) => new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(time))
    const dailyValues = (points: { time: string; value: number }[]) => {
      const days = new Map<string, { weekday: number; value: number; count: number }>()
      points.forEach((point) => {
        const key = dateKey(point.time)
        const day = days.get(key) ?? { weekday: weekdayIndex(point.time), value: 0, count: 0 }
        day.value += point.value
        day.count += 1
        days.set(key, day)
      })
      const grouped = Array.from({ length: 7 }, () => ({ value: 0, days: 0 }))
      days.forEach((day) => {
        const group = grouped[day.weekday]
        group.value += metric === 'energy' ? day.value : day.value / day.count
        group.days += 1
      })
      return grouped.map((group) => group.days ? group.value / group.days : 0)
    }
    const actualByWeekday = dailyValues(actual)
    const forecastByWeekday = dailyValues(predictions.map((point) => ({
      time: point.forecast_time,
      value: point.predicted_value,
    })))
    const values = [...actualByWeekday, ...forecastByWeekday]
    if (!values.length) return null
    const dataMin = Math.min(...values)
    const dataMax = Math.max(...values)
    const padding = dataMax > dataMin ? (dataMax - dataMin) * 0.12 : Math.max(Math.abs(dataMax) * 0.08, 1)
    const min = Math.min(0, dataMin - padding)
    const max = Math.max(1, dataMax + padding)
    const plot = { left: 76, right: 1240, top: 24, bottom: 278 }
    const span = max - min
    return {
      actual: actualByWeekday,
      predicted: forecastByWeekday,
      weekdays: weekdayNames,
      plot,
      min,
      max,
      grid: [0, 1, 2, 3].map((index) => ({
        y: plot.top + index * ((plot.bottom - plot.top) / 3),
        value: max - index * (span / 3),
      })),
    }
  }, [forecast, language, metric])



  async function startTraining() {
    const token = getToken()
    if (!token || !activeDeviceId) return
    setSaving(true)
    try {
      const result = await api.requestForecastTraining(token, activeDeviceId, horizon, metric)
      setTraining({ device_id: result.device_id, status: result.status })
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t('Training tidak dapat dimulai.'))
    } finally {
      setSaving(false)
    }
  }

  const canTrain = user.role === 'admin' || user.role === 'operator'
  const selectedMetric = ENERGY_METRICS.find((item) => item.key === metric) ?? ENERGY_METRICS[0]
  const metrics = forecast?.metrics
  const activeModel = forecast?.model_used === 'ar1'
    ? 'AR(1)'
    : forecast?.model_used === 'moving_average'
      ? 'Moving Average'
      : forecast?.model_used || 'Belum dilatih'
  const chosenMetrics = forecast?.model_used && metrics
    ? metrics[forecast.model_used as keyof typeof metrics]
    : null
  const selectedHorizon = t(HORIZONS.find((item) => item.hours === horizon)?.label ?? '30 Hari ke Depan')
  const device = deviceList.find((item) => item.device_id === activeDeviceId)
  const number = (value: number, digits = 1) =>
    new Intl.NumberFormat(language === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: digits }).format(value)
  const latestActual = forecast?.actual[forecast.actual.length - 1]
  const latestActualTime = latestActual
    ? new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'id-ID', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }).format(new Date(latestActual.time))
    : null
  const totalPredicted = forecast?.predictions.reduce((sum, item) => sum + item.predicted_value, 0) ?? 0

  return (
    <div className="min-h-screen bg-slate-50">
      <PageHeader iconClassName="bg-blue-600" icon={TrendingUp} title={t('Forecasting Energy')} subtitle={t('Prediksi konsumsi energi menggunakan data historis')} />
      <main className="w-full px-4 py-5 sm:px-6 lg:px-8">
        <div className="grid items-start gap-4 xl:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="space-y-3">
            <FilterCard title={t('Pilih Device')} icon={Cpu}>
              <div className="space-y-2">
                {deviceList.map((item) => (
                  <button
                    key={item.device_id}
                    type="button"
                    onClick={() => setDeviceId(item.device_id)}
                    className={cn(
                      'w-full rounded-xl border p-3 text-left transition',
                      activeDeviceId === item.device_id
                        ? 'border-blue-500 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200',
                    )}
                  >
                    <span className="block truncate text-xs font-medium">{item.device_name || item.device_id}</span>
                    <span className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>{item.device_id}{item.location ? ` · ${item.location}` : ''}</span>
                      {activeDeviceId === item.device_id && <CheckCircle2 className="size-3.5 text-blue-600" aria-hidden />}
                    </span>
                  </button>
                ))}
                {deviceList.length === 0 && <p className="text-xs text-slate-500">{t('Belum ada perangkat terdaftar.')}</p>}
              </div>
            </FilterCard>

            <FilterCard title={t('Pilih Parameter')} icon={Activity}>
              <div className="space-y-2">
                {ENERGY_METRICS.map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={metric === key}
                    onClick={() => setMetric(key)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-xl border p-3 text-left text-xs transition',
                      metric === key ? 'border-blue-500 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200',
                    )}
                  >
                    <Icon className="size-4 text-blue-600" aria-hidden />
                    <span className="flex-1">{t(label)}</span>
                    {metric === key && <CheckCircle2 className="size-4 text-blue-600" aria-hidden />}
                  </button>
                ))}
              </div>
            </FilterCard>

            <FilterCard title={t('Periode Forecast')} icon={CalendarDays}>
              <div className="space-y-2">
                {HORIZONS.map((item) => (
                  <button
                    key={item.hours}
                    type="button"
                    onClick={() => setHorizon(item.hours)}
                    aria-pressed={horizon === item.hours}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition',
                      horizon === item.hours ? 'border-blue-500 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    <Clock3 className="size-3.5" aria-hidden />{t(item.label)}
                    {horizon === item.hours && <CheckCircle2 className="ml-auto size-3.5 text-blue-600" aria-hidden />}
                  </button>
                ))}
              </div>
            </FilterCard>

            {canTrain && <Button className="w-full bg-linear-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 focus-visible:outline-blue-600" onClick={() => void startTraining()} loading={saving || training?.status === 'queued' || training?.status === 'running'} disabled={!activeDeviceId}>
              <TrendingUp className="size-4" aria-hidden /> {t('Generate Forecast')}
            </Button>}
          </aside>

          <div className="min-w-0 space-y-4">
            {error && <Alert variant="error">{error}</Alert>}

            <section className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4" aria-label={t('Ringkasan forecast')}>
              <SummaryCard icon={TrendingUp} color="rose" label="Tren Forecast" value={chosenMetrics ? `${number(chosenMetrics.mape)}% MAPE` : 'Belum tersedia'} note="Akurasi model (holdout)" />
              <SummaryCard icon={Activity} color="blue" label="Rata-rata Forecast" value={forecast?.predictions.length ? `${number(forecast.predictions.reduce((sum, item) => sum + item.predicted_value, 0) / forecast.predictions.length)} ${selectedMetric.unit}` : '—'} note={selectedHorizon} />
              <SummaryCard icon={ArrowUpRight} color="amber" label="Estimasi Biaya" value={metric === 'energy' && forecast?.predictions.length ? `${language === 'en' ? 'IDR' : 'Rp'} ${number(forecast.predictions.reduce((sum, item) => sum + item.predicted_value, 0) * forecast.price_per_kwh, 0)}` : '—'} note={metric === 'energy' && forecast ? `${t('Tarif')} ${language === 'en' ? 'IDR' : 'Rp'} ${number(forecast.price_per_kwh, 2)} / kWh` : selectedMetric.label} />
              <SummaryCard icon={CheckCircle2} color="green" label="Model Aktif" value={t(activeModel)} note={training?.status === 'completed' ? 'Training terbaru selesai' : forecast?.model_used ? 'Model hasil evaluasi historis' : 'Belum ada model terlatih'} />
            </section>

            {forecast?.training_data_source === 'sample' && (
              <Alert variant="warning">{t('Forecast ini memakai data simulasi karena data aktual parameter belum tersedia.')}</Alert>
            )}

            <section className={`grid gap-3 sm:grid-cols-2 ${metric === 'energy' ? '2xl:grid-cols-5' : '2xl:grid-cols-4'}`}>
              <SummaryCard icon={Activity} color="slate" label="Aktual Terakhir" value={latestActual ? `${number(latestActual.value)} ${selectedMetric.unit}` : '—'} note={latestActualTime ? `${latestActualTime} WIB · ${forecast?.actual.length ?? 0} ${t('titik historis')}` : t('Belum ada data aktual')} />
              {metric === 'energy' && <SummaryCard icon={TrendingUp} color="blue" label="Total Energi Prediksi" value={forecast?.predictions.length ? `${number(totalPredicted)} ${selectedMetric.unit}` : '—'} note={selectedHorizon} />}
              <SummaryCard icon={ArrowUpRight} color="rose" label="Prediksi Maksimum" value={forecast?.predictions.length ? `${number(Math.max(...forecast.predictions.map((item) => item.predicted_value)))} ${selectedMetric.unit}` : '—'} note="Puncak forecast" />
              <SummaryCard icon={ArrowDownRight} color="green" label="Prediksi Minimum" value={forecast?.predictions.length ? `${number(Math.min(...forecast.predictions.map((item) => item.predicted_value)))} ${selectedMetric.unit}` : '—'} note="Nilai minimum" />
              <SummaryCard icon={Cpu} color="purple" label="Data Model" value={device?.status === 'online' ? 'Online' : device?.status === 'offline' ? 'Offline' : '—'} note="Status perangkat" />
            </section>

            {loading ? (
              <Card className="p-8 text-center text-sm text-slate-500" role="status">{t('Memuat data forecasting...')}</Card>
            ) : !deviceList.length ? (
              <Card className="p-8 text-center text-sm text-slate-500">{t('Belum ada perangkat terdaftar.')}</Card>
            ) : (
              <div className="space-y-4">
                <ForecastChart
                  actual={forecast?.actual ?? []}
                  predictions={forecast?.predictions ?? []}
                  deviceLabel={device?.device_name || activeDeviceId}
                  metricLabel={selectedMetric.label}
                  unit={selectedMetric.unit}
                  horizonLabel={selectedHorizon}
                />
                <Card className="min-w-0 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold text-slate-900">{t('Distribusi Historis vs Forecast per Hari')}</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{device?.device_name || activeDeviceId} · {t(selectedMetric.label)}</p>
                  {chart ? (
                    <div className="mt-4 overflow-x-auto rounded-xl border border-slate-100 bg-linear-to-br from-slate-50 via-white to-emerald-50/70 px-2 pt-2">
                      <svg viewBox="0 0 1260 330" role="img" aria-label={t('Diagram batang historis dan forecast per hari dalam seminggu')} className="h-72 min-w-[760px] w-full">
                        {chart.grid.map(({ y, value }) => (
                          <g key={y}>
                            <line x1={chart.plot.left} x2={chart.plot.right} y1={y} y2={y} stroke="#cbd5e1" strokeOpacity="0.7" strokeDasharray="3 5" />
                            <text x={chart.plot.left - 10} y={y + 4} textAnchor="end" fill="#64748b" fontSize="10">{number(value)}{selectedMetric.unit ? ` ${selectedMetric.unit}` : ''}</text>
                          </g>
                        ))}
                        {chart.weekdays.map((day, index) => {
                          const groupWidth = (chart.plot.right - chart.plot.left) / 7
                          const barWidth = Math.min(42, groupWidth * 0.3)
                          const center = chart.plot.left + groupWidth * (index + 0.5)
                          const actualValue = chart.actual[index]
                          const predictedValue = chart.predicted[index]
                          const actualY = chart.plot.bottom - ((actualValue - chart.min) / (chart.max - chart.min)) * (chart.plot.bottom - chart.plot.top)
                          const predictedY = chart.plot.bottom - ((predictedValue - chart.min) / (chart.max - chart.min)) * (chart.plot.bottom - chart.plot.top)
                          return <g key={day}>
                            {actualValue > 0 && <rect x={center - barWidth - 2} y={actualY} width={barWidth} height={chart.plot.bottom - actualY} rx="3" fill="#22c55e"><title>{`${t('Data Historis')}: ${number(actualValue)} ${selectedMetric.unit}`}</title></rect>}
                            {predictedValue > 0 && <rect x={center + 2} y={predictedY} width={barWidth} height={chart.plot.bottom - predictedY} rx="3" fill="#3b82f6"><title>{`${t('Forecast')}: ${number(predictedValue)} ${selectedMetric.unit}`}</title></rect>}
                            <text x={center} y="306" textAnchor="middle" fill="#475569" fontSize="11">{day}</text>
                          </g>
                        })}
                      </svg>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-3 pb-3 pt-2 text-xs text-slate-500">
                        <div className="flex flex-wrap gap-x-4 gap-y-2">
                          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-600" />{t('Data Historis')}</span>
                          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-blue-600" />{t('Forecast')}</span>
                        </div>
                        <span>{t(selectedMetric.label)} · {forecast?.actual.length ?? 0} {t('titik aktual')}</span>
                      </div>
                    </div>
                  ) : <p className="mt-5 text-sm text-slate-500">{t('Belum ada data aktual atau forecast untuk parameter ini.')}</p>}
                </Card>
                <Card className="min-w-0 p-4 sm:p-5">
                  <h2 className="font-semibold text-slate-900">{t('Simulasi Efisiensi')}</h2>
                  <p className="mt-1 text-xs text-slate-500">{t('Simulasikan dampak mematikan sebagian perangkat terhadap konsumsi dan biaya.')}</p>
                  <div className="mt-4 space-y-2">
                    {deviceList.map((device) => {
                      const checked = simulatedOff.includes(device.device_id)
                      return <label key={device.device_id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                        <input type="checkbox" checked={checked} onChange={(event) => setSimulatedOff((current) => event.target.checked ? [...current, device.device_id] : current.filter((id) => id !== device.device_id))} />
                        <span className="truncate">{device.device_name || device.device_id}</span>
                      </label>
                    })}
                  </div>
                  {simulation ? (
                    <div className="mt-4 grid gap-2 sm:grid-cols-3">
                      <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{t('Baseline')}</p><p className="font-semibold text-slate-900">{number(simulation.baseline_energy_kwh, 3)} kWh</p></div>
                      <div className="rounded-lg bg-emerald-50 p-3"><p className="text-xs text-emerald-700">{t('Hemat Energi')}</p><p className="font-semibold text-emerald-900">{number(simulation.saved_energy_kwh, 3)} kWh</p></div>
                      <div className="rounded-lg bg-amber-50 p-3"><p className="text-xs text-amber-700">{t('Hemat Biaya')}</p><p className="font-semibold text-amber-900">Rp {number(simulation.saved_cost_idr, 0)}</p></div>
                    </div>
                  ) : <p className="mt-4 text-sm text-slate-500">{t('Pilih satu atau lebih perangkat untuk melihat hasil simulasi.')}</p>}
                </Card>
                <ForecastTable
                  actual={forecast?.actual ?? []}
                  predictions={forecast?.predictions ?? []}
                  deviceId={activeDeviceId}
                  metricLabel={selectedMetric.label}
                  unit={selectedMetric.unit}
                />
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

function FilterCard({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  const { t } = useTranslation()
  return <Card className="space-y-3 p-3.5">
    <h2 className="flex items-center gap-2 text-sm font-medium text-slate-800"><Icon className="size-4 text-blue-600" aria-hidden />{t(title)}</h2>
    {children}
  </Card>
}
function SummaryCard({ icon: Icon, color, label, value, note }: { icon: LucideIcon; color: string; label: string; value: string; note: string }) {
  const { t } = useTranslation()
  const palette: Record<string, string> = {
    rose: 'bg-rose-50 text-rose-600',
    blue: 'bg-blue-50 text-blue-600',
    amber: 'bg-amber-50 text-amber-600',
    green: 'bg-emerald-50 text-emerald-600',
    slate: 'bg-slate-100 text-slate-600',
    purple: 'bg-purple-50 text-purple-600',
  }
  return <Card className="min-w-0 p-3.5">
    <div className="flex items-center justify-between gap-2">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', palette[color])}><Icon className="size-4" aria-hidden /></span>
      <span className="truncate text-[11px] text-slate-500">{t(label)}</span>
    </div>
    <p className="mt-3 truncate text-base font-semibold text-slate-900" title={value}>{value}</p>
    <p className="mt-1 truncate text-[11px] text-slate-500">{t(note)}</p>
  </Card>
}

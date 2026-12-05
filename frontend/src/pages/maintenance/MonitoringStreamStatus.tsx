import { Activity, CircleAlert, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useUser } from '../../auth/auth-context'
import { getToken } from '../../auth/tokenStorage'
import { Alert } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { API_URL, api, type AnomalyItem } from '../../lib/api'
import { useTranslation } from '../../lib/i18n'
import { formatRelative } from '../../lib/utils'

interface LiveReading {
  device_id: string
  device_name: string | null
  status: 'online' | 'offline' | 'error'
  time: string | null
  arus: number | null
  tegangan: number | null
  daya: number | null
}

interface TrendSample {
  time: string
  arus: number | null
  tegangan: number | null
  daya: number | null
}

interface StreamMessage {
  type: 'readings'
  items: LiveReading[]
}

export function MonitoringStreamStatus({ deviceId, onReadings }: { deviceId?: string; onReadings?: (items: LiveReading[]) => void }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting')
  const [readings, setReadings] = useState<LiveReading[]>([])
  const [history, setHistory] = useState<Record<string, TrendSample[]>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let retryTimer: number | undefined
    let socket: WebSocket | null = null
    let retryDelay = 1000
    const token = getToken()
    if (!token) return

    const connect = () => {
      if (!active) return
      const url = new URL(API_URL)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.pathname = '/monitoring/stream'
      if (deviceId) url.searchParams.set('device_id', deviceId)
      socket = new WebSocket(url)
      socket.onopen = () => {
        if (!active) return
        socket?.send(JSON.stringify({ type: 'auth', token }))
      }
      socket.onmessage = (event) => {
        if (!active) return
        try {
          const message = JSON.parse(event.data) as StreamMessage
          if (message.type === 'readings' && Array.isArray(message.items)) {
            retryDelay = 1000
            setStatus('connected')
            setError(null)
            setReadings(message.items)
            onReadings?.(message.items)
            setHistory((previous) => {
              const next = { ...previous }
              for (const reading of message.items) {
                if (!reading.time) continue
                const samples = next[reading.device_id] ?? []
                if (samples.at(-1)?.time === reading.time) continue
                next[reading.device_id] = [
                  ...samples,
                  { time: reading.time, arus: reading.arus, tegangan: reading.tegangan, daya: reading.daya },
                ].slice(-60)
              }
              return next
            })
          }
        } catch {
          setError(t('Format data stream tidak valid.'))
        }
      }
      socket.onerror = () => {
        if (active) setError(t('Koneksi realtime terputus; sistem akan mencoba kembali.'))
      }
      socket.onclose = (event) => {
        if (!active) return
        setStatus('disconnected')
        if (event.code === 1008) {
          setError(t('Sesi login tidak berlaku untuk stream. Login ulang untuk menyambungkan kembali.'))
          return
        }
        retryTimer = window.setTimeout(connect, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 15_000)
      }
    }
    connect()
    return () => {
      active = false
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      socket?.close()
    }
  }, [deviceId, onReadings, t])

  const authenticated = Boolean(getToken())
  const visibleStatus = authenticated ? status : 'disconnected'
  const statusLabel = !authenticated ? t('Tidak terautentikasi') : visibleStatus === 'connected' ? t('Terhubung') : visibleStatus === 'connecting' ? t('Menghubungkan') : t('Menyambung ulang')
  return (
    <Card className="space-y-3 border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-emerald-700" aria-hidden />
          <h2 className="font-semibold text-slate-900">{t('Stream perangkat')}</h2>
        </div>
        <span className="flex items-center gap-2 text-xs text-slate-600" role="status">
          <span className={`size-2 rounded-full ${visibleStatus === 'connected' ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'}`} />
          {statusLabel}
        </span>
      </div>
      {!authenticated && <Alert variant="error">{t('Sesi login tidak tersedia untuk stream realtime.')}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}
      {!readings.length ? (
        <p className="text-sm text-slate-500">{status === 'connected' ? t('Menunggu data perangkat...') : t('Data realtime belum tersedia.')}</p>
      ) : (
        <>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {readings.map((reading) => (
            <div key={reading.device_id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800">{reading.device_name || reading.device_id}</p>
                <p className="text-xs text-slate-500">{reading.time ? formatRelative(reading.time) : t('Belum ada bacaan')}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-medium text-slate-800">{reading.daya == null ? '—' : `${reading.daya.toFixed(1)} W`}</p>
                <p className={`text-xs ${reading.status === 'online' ? 'text-emerald-700' : 'text-rose-700'}`}>{reading.status}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {readings.map((reading) => (
            <LiveTrendCard
              key={reading.device_id}
              name={reading.device_name || reading.device_id}
              samples={history[reading.device_id] ?? []}
            />
          ))}
        </div>
        </>
      )}
    </Card>
  )
}

function LiveTrendCard({ name, samples }: { name: string; samples: TrendSample[] }) {
  const { t } = useTranslation()
  const chart = (key: 'arus' | 'tegangan' | 'daya') => {
    const values = samples.map((sample) => sample[key]).filter((value): value is number => value !== null)
    if (values.length < 2) return null
    const min = Math.min(...values)
    const span = Math.max(...values) - min || 1
    return values.map((value, index) =>
      `${10 + index * (180 / (values.length - 1))},${48 - ((value - min) / span) * 38}`,
    ).join(' ')
  }
  const series = [
    { key: 'daya' as const, label: 'Daya (W)', color: '#2563eb' },
    { key: 'tegangan' as const, label: 'Tegangan (V)', color: '#7c3aed' },
    { key: 'arus' as const, label: 'Arus (A)', color: '#d97706' },
  ]
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <h3 className="truncate text-xs font-medium text-slate-700">{name} · {t('Tren realtime')}</h3>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {series.map((item) => {
          const points = chart(item.key)
          return (
            <div key={item.key} className="min-w-0">
              <p className="truncate text-[10px] text-slate-500">{t(item.label)}</p>
              <svg viewBox="0 0 200 56" role="img" aria-label={`${t(item.label)} realtime untuk ${name}`} className="mt-1 h-12 w-full">
                <line x1="10" x2="190" y1="50" y2="50" stroke="#e2e8f0" />
                {points && <polyline points={points} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
              </svg>
            </div>
          )
        })}
      </div>
      <p className="mt-1 text-[10px] text-slate-400">{samples.length} {t('sampel')} · {t('60 sampel terakhir')}</p>
    </div>
  )
}

export function AnomalyPanel({ deviceId }: { deviceId?: string }) {
  const { t } = useTranslation()
  const user = useUser()
  const [periodHours, setPeriodHours] = useState(24)
  const [items, setItems] = useState<AnomalyItem[]>([])
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const range = useCallback(() => {
    const end = new Date()
    const start = new Date(end.getTime() - periodHours * 60 * 60 * 1000)
    return { start: start.toISOString(), end: end.toISOString() }
  }, [periodHours])

  const load = useCallback(async () => {
    const token = getToken()
    if (!token) {
      setError(t('Sesi login tidak tersedia.'))
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const { start, end } = range()
      setItems(await api.anomalies(token, deviceId, start, end))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t('Gagal memuat anomali.'))
    } finally {
      setLoading(false)
    }
  }, [deviceId, range, t])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function detect() {
    const token = getToken()
    if (!token) return
    setWorking(true)
    setMessage(null)
    try {
      const { start, end } = range()
      const result = await api.detectAnomalies(token, deviceId, start, end)
      setMessage(t('{count} anomali baru terdeteksi.').replace('{count}', String(result.created)))
      await load()
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t('Deteksi anomali gagal.'))
    } finally {
      setWorking(false)
    }
  }

  const canDetect = user.role === 'admin' || user.role === 'operator'
  return (
    <Card className="space-y-3 border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><CircleAlert className="size-4 text-amber-600" aria-hidden /><h2 className="font-semibold text-slate-900">{t('Deteksi anomali daya')}</h2></div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="anomaly-period">{t('Rentang deteksi anomali')}</label>
          <select id="anomaly-period" value={periodHours} onChange={(event) => setPeriodHours(Number(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs text-slate-700">
            {[1, 6, 24, 24 * 7, 24 * 30].map((hours) => <option key={hours} value={hours}>{t(hours < 24 ? '{count} jam terakhir' : hours === 24 ? '24 jam terakhir' : '{count} hari terakhir').replace('{count}', String(hours < 24 ? hours : hours / 24))}</option>)}
          </select>
          {canDetect && <Button variant="outline" size="sm" onClick={() => void detect()} loading={working}><RefreshCw className="size-4" aria-hidden />{t('Jalankan Deteksi')}</Button>}
        </div>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}
      {loading ? <p className="text-sm text-slate-500">{t('Memuat anomali...')}</p> : items.length === 0 ? (
        <p className="text-sm text-slate-500">{t('Tidak ada anomali tersimpan dalam rentang ini.')}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
              <span className="text-slate-700">{item.description || item.anomaly_type || t('Anomali')} · {item.device_id}</span>
              <span className="text-xs text-slate-500">{item.severity} · {formatRelative(item.detected_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

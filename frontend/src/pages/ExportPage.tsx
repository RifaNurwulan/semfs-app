import { Download, FileJson, FileSpreadsheet, FileText, Loader2, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { getToken } from '../auth/tokenStorage'
import { PageHeader } from '../components/layout/PageHeader'
import { Card } from '../components/ui/card'
import { api, type ExportFormat, type ExportHistoryItem, type ExportParams, type ReportSummary } from '../lib/api'
import { useDevices } from '../lib/useDevices'

const FORMATS: { value: ExportFormat; label: string; icon: typeof FileText }[] = [
  { value: 'csv', label: 'CSV', icon: FileSpreadsheet },
  { value: 'json', label: 'JSON', icon: FileJson },
  { value: 'pdf', label: 'PDF', icon: FileText },
]

const localDate = (d: Date) => d.toLocaleDateString('en-CA') // YYYY-MM-DD
const nf = (v: number | null | undefined, digits = 2) =>
  v == null ? '-' : v.toLocaleString('id-ID', { maximumFractionDigits: digits })
const rupiah = (v: number) => 'Rp ' + Math.round(v).toLocaleString('id-ID')

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function ExportPage() {
  const { devices } = useDevices()
  const [deviceId, setDeviceId] = useState('')
  const [startDate, setStartDate] = useState(() => localDate(new Date(Date.now() - 6 * 86_400_000)))
  const [endDate, setEndDate] = useState(() => localDate(new Date()))

  const [report, setReport] = useState<ReportSummary | null>(null)
  const [history, setHistory] = useState<ExportHistoryItem[]>([])
  const [busy, setBusy] = useState<ExportFormat | 'report' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const params = (): ExportParams => ({
    start: `${startDate}T00:00:00`,
    end: `${endDate}T23:59:59`,
    deviceId: deviceId || undefined,
  })

  const loadHistory = useCallback(async () => {
    const token = getToken()
    if (!token) return
    try {
      setHistory(await api.exportHistory(token, 10))
    } catch {
      /* riwayat bersifat tambahan, abaikan jika gagal */
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void loadHistory(), 0)
    return () => clearTimeout(t)
  }, [loadHistory])

  const validate = () => {
    if (!startDate || !endDate) return 'Tanggal awal dan akhir wajib diisi.'
    if (startDate > endDate) return 'Tanggal awal tidak boleh melewati tanggal akhir.'
    return null
  }

  async function generateReport() {
    const token = getToken()
    const invalid = validate()
    if (invalid || !token) return setError(invalid ?? 'Sesi berakhir, silakan login ulang.')
    setBusy('report')
    setError(null)
    try {
      setReport(await api.reportSummary(token, params()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat laporan.')
    } finally {
      setBusy(null)
    }
  }

  async function download(format: ExportFormat) {
    const token = getToken()
    const invalid = validate()
    if (invalid || !token) return setError(invalid ?? 'Sesi berakhir, silakan login ulang.')
    setBusy(format)
    setError(null)
    try {
      const blob = await api.downloadExport(token, format, params())
      const prefix = format === 'pdf' ? 'semfs_laporan' : 'semfs_data'
      saveBlob(blob, `${prefix}_${deviceId || 'semua'}_${startDate}_${endDate}.${format}`)
      void loadHistory()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh file.')
    } finally {
      setBusy(null)
    }
  }

  const field = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200'

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader
        icon={FileText}
        iconClassName="bg-orange-500"
        title="Ekspor & Laporan"
        subtitle="Generate dan export data laporan energi"
      />

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <Card className="p-6">
          <h2 className="mb-4 font-semibold text-gray-900">Filter Data</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="text-sm text-gray-600">
              Device
              <select className={field} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
                <option value="">Semua device</option>
                {devices?.map((d) => (
                  <option key={d.device_id} value={d.device_id}>
                    {d.device_name || d.device_id}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-gray-600">
              Tanggal awal
              <input type="date" className={field} value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label className="text-sm text-gray-600">
              Tanggal akhir
              <input type="date" className={field} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void generateReport()}
              disabled={busy !== null}
              className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-orange-600 disabled:opacity-60"
            >
              {busy === 'report' ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              Buat Laporan
            </button>
            <span className="text-sm text-gray-400">|</span>
            {FORMATS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => void download(value)}
                disabled={busy !== null}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-100 disabled:opacity-60"
              >
                {busy === value ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
                <Download className="size-3.5" aria-hidden />
                {label}
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </Card>

        {report && (
          <Card className="p-6">
            <h2 className="mb-4 font-semibold text-gray-900">Ringkasan Laporan</h2>
            <div className="mb-5 grid gap-4 sm:grid-cols-3">
              <Stat label="Total energi" value={`${nf(report.total_energy_kwh)} kWh`} />
              <Stat label="Total biaya" value={rupiah(report.total_cost)} />
              <Stat label="Tarif" value={`${rupiah(report.price_per_kwh)}/kWh`} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 text-gray-500">
                  <tr>
                    {['Device', 'Lokasi', 'Sampel', 'Rata2 Daya (W)', 'Puncak (W)', 'PF', 'Energi (kWh)', 'Biaya'].map((h) => (
                      <th key={h} className="px-3 py-2 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.devices.length === 0 && (
                    <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-400">Tidak ada data pada periode ini.</td></tr>
                  )}
                  {report.devices.map((d) => (
                    <tr key={d.device_id} className="border-b border-gray-100">
                      <td className="px-3 py-2 font-medium text-gray-900">{d.device_name || d.device_id}</td>
                      <td className="px-3 py-2">{d.location ?? '-'}</td>
                      <td className="px-3 py-2">{d.sample_count.toLocaleString('id-ID')}</td>
                      <td className="px-3 py-2">{nf(d.avg_power_w)}</td>
                      <td className="px-3 py-2">{nf(d.peak_power_w)}</td>
                      <td className="px-3 py-2">{nf(d.avg_power_factor, 3)}</td>
                      <td className="px-3 py-2">{nf(d.energy_kwh, 3)}</td>
                      <td className="px-3 py-2">{rupiah(d.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card className="p-6">
          <h2 className="mb-4 font-semibold text-gray-900">Riwayat Ekspor</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 text-gray-500">
                <tr>
                  {['Waktu', 'Format', 'File', 'Baris', 'Oleh'].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.length === 0 && (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-gray-400">Belum ada riwayat ekspor.</td></tr>
                )}
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-gray-100">
                    <td className="px-3 py-2">{new Date(h.exported_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}</td>
                    <td className="px-3 py-2 uppercase">{h.format}</td>
                    <td className="px-3 py-2">{h.filename ?? '-'}</td>
                    <td className="px-3 py-2">{h.row_count.toLocaleString('id-ID')}</td>
                    <td className="px-3 py-2">{h.performed_by ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </main>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-orange-100 bg-orange-50 p-4">
      <p className="text-xs text-orange-700">{label}</p>
      <p className="mt-1 text-lg font-semibold text-gray-900">{value}</p>
    </div>
  )
}
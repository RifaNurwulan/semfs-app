import { CalendarDays, CheckCircle2, Download, FileText } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { getToken } from '../auth/tokenStorage'
import { PageHeader } from '../components/layout/PageHeader'
import { Alert } from '../components/ui/alert'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { TABLE_PAGE_SIZE, TablePagination } from '../components/ui/table-pagination'
import { api, type ExportHistoryItem, type ExportSummary } from '../lib/api'
import { ENERGY_METRICS, type EnergyMetricKey } from '../lib/energyMetrics'
import { useTranslation } from '../lib/i18n'
import { useDevices } from '../lib/useDevices'
import { cn, downloadBlob } from '../lib/utils'

function toLocalInput(date: Date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return shifted.toISOString().slice(0, 16)
}

function localMonthStart(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function formatPeriod(start: string, end: string, language: 'id' | 'en') {
  if (!start || !end) return 'Belum dipilih'
  const locale = language === 'en' ? 'en-US' : 'id-ID'
  return `${new Date(start).toLocaleDateString(locale)} – ${new Date(end).toLocaleDateString(locale)}`
}

function reportFilename(start: string, end: string, format: 'csv' | 'json' | 'pdf') {
  const datePart = (value: string) => value.slice(0, 10).replaceAll('-', '')
  return `laporan-energi-${datePart(start)}-${datePart(end)}.${format}`
}

export default function ExportPage() {
  const { t, language } = useTranslation()
  const { devices } = useDevices()
  const now = new Date()
  const [startTime, setStartTime] = useState(toLocalInput(new Date(now.getTime() - 7 * 86400_000)))
  const [endTime, setEndTime] = useState(toLocalInput(now))
  const [deviceId, setDeviceId] = useState('')
  const [metrics, setMetrics] = useState<EnergyMetricKey[]>(['energy', 'tegangan', 'arus'])
  const [format, setFormat] = useState<'csv' | 'json' | 'pdf'>('csv')
  const [loading, setLoading] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [report, setReport] = useState<ExportSummary | null>(null)
  const [reportPage, setReportPage] = useState(1)
  const [history, setHistory] = useState<ExportHistoryItem[]>([])
  const [historyPage, setHistoryPage] = useState(1)
  const [historyHasNext, setHistoryHasNext] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const loadHistory = useCallback(async (page = 1) => {
    const token = getToken()
    if (!token) {
      setHistoryLoading(false)
      return
    }
    setHistoryLoading(true)
    try {
      const results = await api.exportHistory(token, TABLE_PAGE_SIZE + 1, (page - 1) * TABLE_PAGE_SIZE)
      setHistory(results.slice(0, TABLE_PAGE_SIZE))
      setHistoryHasNext(results.length > TABLE_PAGE_SIZE)
      setHistoryPage(page)
      setHistoryError(null)
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Gagal memuat riwayat ekspor.')
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadHistory(), 0)
    return () => window.clearTimeout(timer)
  }, [loadHistory])

  const estimatedSize = useMemo(() => {
    const hours = Math.max(0, (new Date(endTime).getTime() - new Date(startTime).getTime()) / 3600_000)
    const meterCount = deviceId ? 1 : Math.max(1, devices?.length ?? 1)
    return Math.max(0, Math.ceil(hours * meterCount * (24 + metrics.length * 12) / 1024))
  }, [deviceId, devices, endTime, metrics.length, startTime])

  function chooseQuickRange(days: number | 'month') {
    const end = new Date()
    const start = days === 'month' ? localMonthStart(end) : new Date(end.getTime() - days * 86400_000)
    setStartTime(toLocalInput(start))
    setEndTime(toLocalInput(end))
    setReport(null)
    setReportPage(1)
    setError(null)
  }

  function toggleMetric(metric: EnergyMetricKey) {
    setMetrics((current) => current.includes(metric)
      ? current.filter((value) => value !== metric)
      : [...current, metric])
  }

  async function exportReport() {
    const token = getToken()
    if (!token) {
      setError('Sesi login tidak tersedia. Silakan login kembali.')
      return
    }
    if (!startTime || !endTime || new Date(startTime) >= new Date(endTime)) {
      setError('Pilih rentang waktu yang valid.')
      return
    }
    if (!metrics.length) {
      setError('Pilih minimal satu parameter laporan.')
      return
    }
    setLoading(true)
    setError(null)
    setMessage(null)
    try {
      const blob = await api.exportEnergy(
        token,
        format,
        new Date(startTime).toISOString(),
        new Date(endTime).toISOString(),
        deviceId || undefined,
        metrics,
      )
      if (blob.size === 0) {
        throw new Error('File laporan kosong. Periksa rentang waktu dan data yang tersedia.')
      }
      downloadBlob(blob, reportFilename(startTime, endTime, format))
      setMessage('Laporan berhasil dibuat dan diunduh.')
      void loadHistory(1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor laporan.')
    } finally {
      setLoading(false)
    }
  }

  async function previewReport() {
    const token = getToken()
    if (!token) {
      setError('Sesi login tidak tersedia. Silakan login kembali.')
      return
    }
    if (!startTime || !endTime || new Date(startTime) >= new Date(endTime)) {
      setError('Pilih rentang waktu yang valid.')
      return
    }
    setPreviewLoading(true)
    setError(null)
    try {
      const result = await api.exportSummary(
        token,
        new Date(startTime).toISOString(),
        new Date(endTime).toISOString(),
        deviceId || undefined,
      )
      setReport(result)
      setReportPage(1)
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t('Gagal membuat pratinjau laporan.'))
    } finally {
      setPreviewLoading(false)
    }
  }

  const currency = (value: number) =>
    `${language === 'en' ? 'IDR' : 'Rp'} ${new Intl.NumberFormat(language === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 0 }).format(value)}`
  const measurement = (value: number | null, unit: string, digits = 2) =>
    value == null
      ? '—'
      : `${value.toLocaleString(language === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`
  const reportPageCount = Math.max(1, Math.ceil((report?.devices.length ?? 0) / TABLE_PAGE_SIZE))
  const currentReportPage = Math.min(reportPage, reportPageCount)
  const visibleReportDevices = report?.devices.slice(
    (currentReportPage - 1) * TABLE_PAGE_SIZE,
    currentReportPage * TABLE_PAGE_SIZE,
  ) ?? []

  return (
    <div className="min-h-screen bg-slate-50">
      <PageHeader iconClassName="bg-orange-500" icon={FileText} title={t('Ekspor & Laporan')} subtitle={t('Generate dan export data laporan energi')} />
      <main className="w-full px-4 py-5 sm:px-6 lg:px-8">
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            {error && <Alert variant="error">{t(error)}</Alert>}
            {message && <Alert variant="success">{t(message)}</Alert>}

            <Card className="space-y-4 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 font-medium text-slate-900"><CalendarDays className="size-4 text-orange-600" aria-hidden />{t('Pilih Periode')}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-xs text-slate-600">{t('Tanggal Mulai')}
                  <input type="datetime-local" value={startTime} max={endTime || undefined} onChange={(event) => { setStartTime(event.target.value); setReport(null); setReportPage(1) }} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800" />
                </label>
                <label className="grid gap-1.5 text-xs text-slate-600">{t('Tanggal Selesai')}
                  <input type="datetime-local" value={endTime} min={startTime || undefined} max={toLocalInput(new Date())} onChange={(event) => { setEndTime(event.target.value); setReport(null); setReportPage(1) }} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800" />
                </label>
              </div>
              <div>
                <p className="mb-2 text-xs text-slate-500">{t('Pilih cepat:')}</p>
                <div className="flex flex-wrap gap-2">
                  <QuickRange onClick={() => chooseQuickRange(7)}>{t('7 Hari Terakhir')}</QuickRange>
                  <QuickRange onClick={() => chooseQuickRange(30)}>{t('30 Hari Terakhir')}</QuickRange>
                  <QuickRange onClick={() => chooseQuickRange('month')}>{t('Bulan Ini')}</QuickRange>
                </div>
              </div>
            </Card>

            <Card className="space-y-4 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold text-slate-900">{t('Pilih Parameter')}</h2>
                <button type="button" className="text-xs font-medium text-orange-700 hover:underline" onClick={() => setMetrics(metrics.length === ENERGY_METRICS.length ? [] : ENERGY_METRICS.map((metric) => metric.key))}>
                  {metrics.length === ENERGY_METRICS.length ? t('Hapus Pilihan') : t('Pilih Semua')}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {ENERGY_METRICS.map(({ key, label, Icon }) => {
                  const selected = metrics.includes(key)
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleMetric(key)}
                      className={cn(
                        'flex min-h-14 items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition',
                        selected ? 'border-orange-500 bg-orange-50 text-slate-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', selected ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-500')}><Icon className="size-4" aria-hidden /></span>
                      <span className="flex-1">{t(label)}</span>
                      {selected && <CheckCircle2 className="size-4 shrink-0 text-orange-600" aria-hidden />}
                    </button>
                  )
                })}
              </div>
            </Card>

            <Card className="space-y-3 p-4 sm:p-5">
              <h2 className="text-sm font-medium text-slate-800">{t('Format File')}</h2>
              <div className="grid gap-2 sm:grid-cols-3">
                <FormatOption selected={format === 'csv'} onClick={() => setFormat('csv')} title={t('CSV File')} description={t('Format spreadsheet yang kompatibel dengan Excel')} />
                <FormatOption selected={format === 'json'} onClick={() => setFormat('json')} title={t('JSON File')} description={t('Data laporan terstruktur untuk integrasi')} />
                <FormatOption selected={format === 'pdf'} onClick={() => setFormat('pdf')} title={t('PDF File')} description={t('Laporan siap cetak dan dibagikan')} />
              </div>
            </Card>
          </div>

          <aside className="lg:sticky lg:top-5">
            <Card className="space-y-4 p-4">
              <h2 className="font-medium text-slate-900">{t('Ringkasan Export')}</h2>
              <label className="grid gap-1.5 text-xs text-slate-600">{t('Perangkat')}
                <select value={deviceId} onChange={(event) => { setDeviceId(event.target.value); setReport(null); setReportPage(1) }} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800">
                  <option value="">{t('Semua Perangkat')}</option>
                  {(devices ?? []).map((device) => <option key={device.device_id} value={device.device_id}>{device.device_name || device.device_id}</option>)}
                </select>
              </label>
              <SummaryItem label={t('Periode')} value={formatPeriod(startTime, endTime, language)} />
              <SummaryItem label={t('Parameter')} value={`${metrics.length} ${t('parameter dipilih')}`} />
              <SummaryItem label={t('Format File')} value={format.toUpperCase()} />
              <SummaryItem label={t('Estimasi Ukuran')} value={`~ ${estimatedSize} KB`} />
              <Button variant="outline" className="w-full" onClick={() => void previewReport()} loading={previewLoading}>
                {t('Pratinjau Laporan')}
              </Button>
              <p className="text-[11px] leading-relaxed text-slate-500">
                {format === 'pdf'
                  ? t('PDF dibatasi maksimal 1.000 baris per laporan.')
                  : t('CSV dan JSON di-stream serta dibatasi maksimal 10.000 baris per laporan.')}
              </p>
              <Button className="w-full bg-orange-500 hover:bg-orange-600 focus-visible:outline-orange-600" onClick={() => void exportReport()} loading={loading} disabled={!metrics.length}>
                <Download className="size-4" aria-hidden /> {t('Export Data')}
              </Button>
            </Card>
          </aside>
        </div>

        {report && (
          <Card className="mt-4 space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold text-slate-900">{t('Pratinjau Laporan')}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {formatPeriod(report.period_start, report.period_end, language)}
                </p>
              </div>
              <span className="text-xs text-slate-500">
                {report.total_samples.toLocaleString(language === 'en' ? 'en-US' : 'id-ID')} {t('baris data')}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <SummaryItem label={t('Total Energi')} value={`${report.total_energy_kwh.toLocaleString(language === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 3 })} kWh`} />
              <SummaryItem label={t('Total Biaya')} value={currency(report.total_cost)} />
              <SummaryItem label={t('Tarif per kWh')} value={currency(report.price_per_kwh)} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    {[
                      t('Perangkat'),
                      t('Lokasi'),
                      t('Sampel'),
                      t('Rata-rata Daya'),
                      t('Puncak Daya'),
                      t('Rata-rata Tegangan'),
                      t('Rata-rata Arus'),
                      t('Rata-rata Power Factor'),
                      t('Energi'),
                      t('Biaya'),
                    ].map((heading) => (
                      <th key={heading} className="px-3 py-2 font-medium">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.devices.length === 0 ? (
                    <tr><td colSpan={10} className="px-3 py-6 text-center text-slate-500">{t('Tidak ada data pada periode ini.')}</td></tr>
                  ) : visibleReportDevices.map((item) => (
                    <tr key={item.device_id} className="border-b border-slate-100 text-slate-700 last:border-0">
                      <td className="px-3 py-2 font-medium">{item.device_name || item.device_id}</td>
                      <td className="px-3 py-2">{item.location || '—'}</td>
                      <td className="px-3 py-2">{item.sample_count.toLocaleString(language === 'en' ? 'en-US' : 'id-ID')}</td>
                      <td className="px-3 py-2">{measurement(item.avg_power_w, 'W')}</td>
                      <td className="px-3 py-2">{measurement(item.peak_power_w, 'W')}</td>
                      <td className="px-3 py-2">{measurement(item.avg_voltage_v, 'V')}</td>
                      <td className="px-3 py-2">{measurement(item.avg_current_a, 'A')}</td>
                      <td className="px-3 py-2">{measurement(item.avg_power_factor, '', 3)}</td>
                      <td className="px-3 py-2">{measurement(item.energy_kwh, 'kWh', 3)}</td>
                      <td className="px-3 py-2">{currency(item.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={currentReportPage}
              pageCount={reportPageCount}
              onPageChange={setReportPage}
            />
          </Card>
        )}

        <Card className="mt-4 space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">{t('Riwayat Ekspor')}</h2>
          {historyError && <Alert variant="error">{t(historyError)}</Alert>}
          {historyLoading ? (
            <p className="py-5 text-center text-sm text-slate-500" role="status">{t('Memuat riwayat ekspor...')}</p>
          ) : history.length === 0 ? (
            <p className="py-5 text-center text-sm text-slate-500">{t('Belum ada riwayat ekspor.')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    {[t('Waktu'), t('Format File'), t('Nama File'), t('Baris data'), t('Status'), t('Pengguna')].map((heading) => (
                      <th key={heading} className="px-3 py-2 font-medium">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 text-slate-700 last:border-0">
                      <td className="px-3 py-2 whitespace-nowrap">{new Date(item.exported_at).toLocaleString(language === 'en' ? 'en-US' : 'id-ID', { timeZone: 'Asia/Jakarta' })}</td>
                      <td className="px-3 py-2 uppercase">{item.format}</td>
                      <td className="px-3 py-2">{item.filename || '—'}</td>
                      <td className="px-3 py-2">{item.row_count.toLocaleString(language === 'en' ? 'en-US' : 'id-ID')}</td>
                      <td className="px-3 py-2">{t(item.status === 'success' ? 'Berhasil' : 'Gagal')}</td>
                      <td className="px-3 py-2">{item.performed_by || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <TablePagination
            page={historyPage}
            pageCount={historyPage + (historyHasNext ? 1 : 0)}
            onPageChange={(page) => void loadHistory(page)}
            disabled={historyLoading}
          />
        </Card>
      </main>
    </div>
  )
}

function QuickRange({ children, onClick }: { children: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 transition hover:bg-slate-200">{children}</button>
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return <div className="border-b border-slate-100 pb-3 last:border-0"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 break-words text-sm text-slate-800">{value}</p></div>
}

function FormatOption({ selected, onClick, title, description }: { selected: boolean; onClick: () => void; title: string; description: string }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn('flex min-h-28 items-start gap-3 rounded-xl border p-3 text-left transition', selected ? 'border-orange-500 bg-orange-50' : 'border-slate-200 bg-white hover:bg-slate-50')}>
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', selected ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-600')}><FileText className="size-4" aria-hidden /></span>
      <span><span className="block text-sm font-medium text-slate-900">{title}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span>
      {selected && <CheckCircle2 className="ml-auto size-4 shrink-0 text-orange-600" aria-hidden />}
    </button>
  )
}

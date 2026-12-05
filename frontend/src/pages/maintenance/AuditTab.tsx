import { ScrollText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getToken } from '../../auth/tokenStorage'
import { Alert } from '../../components/ui/alert'
import { Card, CardHeading } from '../../components/ui/card'
import { TABLE_PAGE_SIZE, TablePagination } from '../../components/ui/table-pagination'
import { api, type AuditLog } from '../../lib/api'
import { useTranslation } from '../../lib/i18n'
import { formatDateTime } from '../../lib/utils'

const LABEL: Record<string, string> = {
  login: 'Login', logout: 'Logout', register: 'Daftar akun', profile_update: 'Ubah profil',
  avatar_update: 'Ganti foto profil', avatar_delete: 'Hapus foto profil',
  password_reset_request: 'Minta reset password', password_reset: 'Reset password',
  role_change: 'Ubah role', user_create: 'Tambah pengguna', support_status: 'Status pesan support',
  device_create: 'Tambah device', device_update: 'Ubah device', device_delete: 'Hapus device', device_test: 'Uji koneksi',
  config_backup: 'Backup konfigurasi', config_restore: 'Restore konfigurasi',
}

interface Loaded {
  filter: string
  items: AuditLog[]
  next: number | null
}


export function AuditTab() {
  const { t } = useTranslation()
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const loading = data === null || data.filter !== filter
  const activeData = data?.filter === filter ? data : null
  const loadedPageCount = Math.ceil((activeData?.items.length ?? 0) / TABLE_PAGE_SIZE)
  const pageCount = Math.max(1, loadedPageCount + (activeData?.next ? 1 : 0))
  const currentPage = Math.min(page, pageCount)
  const visibleItems = activeData?.items.slice(
    (currentPage - 1) * TABLE_PAGE_SIZE,
    currentPage * TABLE_PAGE_SIZE,
  ) ?? []

  useEffect(() => {
    const token = getToken()
    if (!token) return
    let active = true
    api
      .auditLogs(token, { action: filter || undefined, limit: TABLE_PAGE_SIZE })
      .then((r) => active && (setData({ filter, items: r.items, next: r.next_before_id }), setError(null)))
      .catch((e: unknown) => active && setError(e instanceof Error ? t(e.message) : t('Gagal memuat log')))
    return () => {
      active = false
    }
  }, [filter, t])

  async function changePage(targetPage: number) {
    if (!activeData || targetPage < 1 || targetPage > pageCount) return
    if (targetPage <= loadedPageCount) {
      setPage(targetPage)
      return
    }

    const token = getToken()
    if (!token || !activeData.next || targetPage !== loadedPageCount + 1) return
    setLoadingMore(true)
    try {
      const r = await api.auditLogs(token, {
        beforeId: activeData.next,
        action: filter || undefined,
        limit: TABLE_PAGE_SIZE,
      })
      setData({ filter, items: [...activeData.items, ...r.items], next: r.next_before_id })
      setPage(targetPage)
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Gagal memuat log'))
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CardHeading icon={<ScrollText className="size-5" />} title={t('Log Aktivitas')} description={t('Siapa melakukan apa, dan kapan')} />
        <select aria-label={t('Filter aksi')} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1) }} className="h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-emerald-500">
          <option value="">{t('Semua aksi')}</option>
          {Object.entries(LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {error && <Alert variant="error" className="mt-4">{error}</Alert>}

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="border-b border-gray-200 text-gray-500">
            <tr>
              {['Waktu (WIB)', 'Pengguna', 'Aksi', 'Detail', 'IP'].map((h) => <th key={h} className="py-3 pr-4 font-medium">{t(h)}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={5} className="py-8 text-center text-gray-500">{t('Memuat log...')}</td></tr>
            ) : activeData?.items.length === 0 ? (
              <tr><td colSpan={5} className="py-8 text-center text-gray-500">{t('Belum ada aktivitas tercatat.')}</td></tr>
            ) : (
              visibleItems.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap py-3 pr-4 text-gray-600">{formatDateTime(l.at)}</td>
                  <td className="py-3 pr-4 font-medium text-gray-900">{l.username ?? '-'}</td>
                  <td className="py-3 pr-4 text-gray-700">{t(LABEL[l.action] ?? l.action)}</td>
                  <td className="py-3 pr-4 text-gray-600">{[l.entity_id, l.detail].filter(Boolean).join(' - ') || '-'}</td>
                  <td className="py-3 font-mono text-xs text-gray-500">{l.ip ?? '-'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!loading && activeData && (
        <TablePagination
          page={currentPage}
          pageCount={pageCount}
          onPageChange={(targetPage) => void changePage(targetPage)}
          disabled={loadingMore}
        />
      )}
    </Card>
  )
}

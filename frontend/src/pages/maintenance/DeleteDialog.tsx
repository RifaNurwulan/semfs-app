import { useState } from 'react'
import { Alert } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Modal } from '../../components/ui/modal'
import { getToken } from '../../auth/tokenStorage'
import { api, ApiError, type Device } from '../../lib/api'
import { useTranslation } from '../../lib/i18n'


export function DeleteDialog({ device, onClose, onDeleted }: { device: Device; onClose: () => void; onDeleted: () => void }) {
  const { t } = useTranslation()
  const [needPurge, setNeedPurge] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(purge: boolean) {
    const token = getToken()
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      await api.deleteDevice(token, device.device_id, purge)
      onDeleted()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.message.includes('data historis')) setNeedPurge(true)
      else setError(err instanceof ApiError ? t(err.message) : t('Terjadi kesalahan. Coba lagi.'))
      setBusy(false)
    }
  }

  return (
    <Modal title={`${t('Hapus')} ${device.device_id}?`} onClose={onClose}>
      <div className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {needPurge ? (
          <>
            <Alert variant="error">
              {t('Device ini punya data historis (pembacaan, forecast, anomali). Menghapusnya akan menghapus seluruh data itu secara permanen. Pertimbangkan menonaktifkan device lewat tombol Ubah.')}
            </Alert>
            <label className="block space-y-2 text-sm text-gray-700">
              {t('Ketik')} <strong>{device.device_id}</strong> {t('untuk melanjutkan')}
              <Input aria-label={t('Konfirmasi Device ID')} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
          </>
        ) : (
          <p className="text-sm text-gray-600">
            {t('Perangkat')} <strong>{device.device_name ?? device.device_id}</strong> ({device.ip_address}) {t('akan dihapus dari konfigurasi.')}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={onClose}>
            {t('Batal')}
          </Button>
          {needPurge ? (
            <Button className="bg-none bg-rose-600 shadow-none hover:bg-rose-700" loading={busy} disabled={confirm !== device.device_id} onClick={() => void run(true)}>
              {t('Hapus beserta semua datanya')}
            </Button>
          ) : (
            <Button className="bg-none bg-rose-600 shadow-none hover:bg-rose-700" loading={busy} onClick={() => void run(false)}>
              {t('Hapus Device')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

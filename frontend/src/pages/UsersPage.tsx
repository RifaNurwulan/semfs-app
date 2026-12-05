import { LifeBuoy, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useUser } from '../auth/auth-context'
import { getToken } from '../auth/tokenStorage'
import { PageHeader } from '../components/layout/PageHeader'
import { Alert } from '../components/ui/alert'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardHeading } from '../components/ui/card'
import { Field, Input } from '../components/ui/input'
import { TABLE_PAGE_SIZE, TablePagination } from '../components/ui/table-pagination'
import { api, ApiError, type EmploymentStatus, type Role, type SupportRequest, type User } from '../lib/api'
import { getFeature, ROLE_LABEL } from '../lib/features'
import { formatDate, formatRelative } from '../lib/utils'
import { useTranslation } from '../lib/i18n'
import { EMAIL_RE, passwordError, USERNAME_RE } from '../lib/validation'

const ROLES: Role[] = ['admin', 'operator', 'viewer']
const EMPLOYMENT_STATUSES: Array<{ value: EmploymentStatus; label: string }> = [
  { value: 'tetap', label: 'Karyawan tetap' },
  { value: 'kontrak', label: 'Karyawan kontrak' },
  { value: 'magang', label: 'Magang' },
  { value: 'lainnya', label: 'Lainnya' },
]
const selectClass =
  'h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 disabled:bg-gray-50 disabled:text-gray-400'

const msg = (err: unknown, t: (text: string) => string) => (err instanceof ApiError ? t(err.message) : t('Terjadi kesalahan. Coba lagi.'))


export default function UsersPage() {
  const { t } = useTranslation()
  const f = getFeature('pengguna')
  const [users, setUsers] = useState<User[] | null>(null)
  const [usersPage, setUsersPage] = useState(1)
  const [support, setSupport] = useState<SupportRequest[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    const token = getToken()
    if (!token) return
    let active = true
    Promise.all([api.listUsers(token), api.listSupport(token)])
      .then(([u, s]) => {
        if (!active) return
        setUsers(u)
        setSupport(s)
      })
      .catch((err) => active && setLoadError(msg(err, t)))
    return () => {
      active = false
    }
  }, [t])

  return (
    <div className="min-h-screen">
      <PageHeader icon={f.icon} iconClassName={f.headerIconBg} title={f.title} subtitle={f.subtitle} />
      <main className="w-full space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {loadError && <Alert variant="error">{loadError}</Alert>}
        <UsersCard users={users} setUsers={setUsers} page={usersPage} onPageChange={setUsersPage} />
        <AddUserCard onCreated={(u) => {
          setUsers((list) => (list ? [...list, u] : [u]))
          setUsersPage(Math.max(1, Math.ceil(((users?.length ?? 0) + 1) / TABLE_PAGE_SIZE)))
        }} />
        <SupportCard items={support} setItems={setSupport} />
      </main>
    </div>
  )
}

function UsersCard({
  users,
  setUsers,
  page,
  onPageChange,
}: {
  users: User[] | null
  setUsers: (u: User[]) => void
  page: number
  onPageChange: (page: number) => void
}) {
  const { t } = useTranslation()
  const me = useUser()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<number | null>(null)
  const pageCount = Math.max(1, Math.ceil((users?.length ?? 0) / TABLE_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visibleUsers = (users ?? []).slice((currentPage - 1) * TABLE_PAGE_SIZE, currentPage * TABLE_PAGE_SIZE)

  async function changeRole(target: User, role: Role) {
    const token = getToken()
    if (!token || role === target.role || !users) return
    setSavingId(target.id)
    setError(null)
    setSuccess(null)
    try {
      const updated = await api.changeRole(token, target.id, role)
      setUsers(users.map((u) => (u.id === updated.id ? updated : u)))
      setSuccess(t('Role {user} diubah menjadi {role}.').replace('{user}', updated.username).replace('{role}', t(ROLE_LABEL[updated.role])))
    } catch (err) {
      setError(msg(err, t))
    } finally {
      setSavingId(null)
    }
  }

  return (
    <Card className="p-6">
      <CardHeading icon={<Users className="size-5" />} title={t('Daftar Pengguna')} description={t('Ubah role untuk mengatur hak akses tiap pengguna')} />
      <div className="mt-5 space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {success && <Alert variant="success">{success}</Alert>}
        {users === null ? (
          <p className="py-6 text-center text-sm text-gray-500">{t('Memuat pengguna...')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 text-gray-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">{t('Pengguna')}</th>
                  <th className="py-3 pr-4 font-medium">{t('Role')}</th>
                  <th className="py-3 pr-4 font-medium">{t('Status Kepegawaian')}</th>
                  <th className="py-3 pr-4 font-medium">{t('Departemen')}</th>
                  <th className="py-3 font-medium">{t('Terdaftar')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visibleUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-gray-900">
                        {u.username} {u.id === me.id && <Badge tone="green">{t('Anda')}</Badge>}
                      </p>
                      <p className="text-gray-500">{u.email}</p>
                    </td>
                    <td className="py-3 pr-4">
                      <select
                        aria-label={`${t('Role untuk')} ${u.username}`}
                        className={selectClass}
                        value={u.role}
                        disabled={u.id === me.id || savingId === u.id}
                        title={u.id === me.id ? t('Tidak bisa mengubah role akun sendiri') : undefined}
                        onChange={(e) => void changeRole(u, e.target.value as Role)}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 pr-4 text-gray-600">
                      {t(EMPLOYMENT_STATUSES.find((status) => status.value === u.employment_status)?.label ?? 'Belum diatur')}
                    </td>
                    <td className="py-3 pr-4 text-gray-600">
                      {u.department && u.department !== '-' ? u.department : t('Belum diatur')}
                    </td>
                    <td className="py-3 text-gray-600">{formatDate(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {users !== null && (
          <TablePagination page={currentPage} pageCount={pageCount} onPageChange={onPageChange} />
        )}
      </div>
    </Card>
  )
}

function AddUserCard({ onCreated }: { onCreated: (u: User) => void }) {
  const { t } = useTranslation()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('viewer')
  const [employmentStatus, setEmploymentStatus] = useState<EmploymentStatus | null>('tetap')
  const [department, setDepartment] = useState('')
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const errors = {
    username: touched && !USERNAME_RE.test(username) ? t('Username 3-50 karakter: huruf, angka, titik, garis bawah, atau strip') : null,
    email: touched && !EMAIL_RE.test(email.trim()) ? t('Format email tidak valid') : null,
    password: touched ? passwordError(password) : null,
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    setError(null)
    setSuccess(null)
    const token = getToken()
    if (!token || !USERNAME_RE.test(username) || !EMAIL_RE.test(email.trim()) || passwordError(password)) return

    setSaving(true)
    try {
      const created = await api.createUser(token, {
        username,
        email: email.trim(),
        password,
        role,
        employment_status: employmentStatus,
        department: department.trim() || '-',
      })
      onCreated(created)
      setSuccess(t('Akun {user} dibuat dengan role {role}.').replace('{user}', created.username).replace('{role}', t(ROLE_LABEL[created.role])))
      setUsername('')
      setEmail('')
      setPassword('')
      setRole('viewer')
      setEmploymentStatus('tetap')
      setDepartment('')
      setTouched(false)
    } catch (err) {
      setError(msg(err, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="p-6">
      <CardHeading icon={<UserPlus className="size-5" />} title={t('Tambah Pengguna')} description={t('Buat akun baru sekaligus menentukan role-nya')} />
      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-5">
        {error && <Alert variant="error">{error}</Alert>}
        {success && <Alert variant="success">{success}</Alert>}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('Username')} htmlFor="add-username" error={errors.username}>
            <Input id="add-username" value={username} onChange={(e) => setUsername(e.target.value)} invalid={!!errors.username} />
          </Field>
          <Field label={t('Email')} htmlFor="add-email" error={errors.email}>
            <Input id="add-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!errors.email} />
          </Field>
          <Field label={t('Password awal')} htmlFor="add-password" error={errors.password} hint={t('Minimal 8 karakter')}>
            <Input id="add-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />
          </Field>
          <Field label={t('Role')} htmlFor="add-role">
            <select id="add-role" className={`${selectClass} h-12 w-full`} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Status Kepegawaian')} htmlFor="add-employment-status">
            <select
              id="add-employment-status"
              className={`${selectClass} h-12 w-full`}
              value={employmentStatus ?? ''}
              onChange={(event) => {
                const status = EMPLOYMENT_STATUSES.find((item) => item.value === event.target.value)
                setEmploymentStatus(status?.value ?? null)
              }}
            >
              <option value="">{t('Belum diatur')}</option>
              {EMPLOYMENT_STATUSES.map((status) => (
                <option key={status.value} value={status.value}>
                  {t(status.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Departemen')} htmlFor="add-department">
            <Input
              id="add-department"
              maxLength={100}
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              placeholder={t('Contoh: Operasional')}
            />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>
            {t('Buat Akun')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function SupportCard({ items, setItems }: { items: SupportRequest[] | null; setItems: (i: SupportRequest[]) => void }) {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil((items?.length ?? 0) / TABLE_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visibleItems = (items ?? []).slice(
    (currentPage - 1) * TABLE_PAGE_SIZE,
    currentPage * TABLE_PAGE_SIZE,
  )

  const resolve = useCallback(
    async (item: SupportRequest) => {
      const token = getToken()
      if (!token || !items || item.status !== 'new') return
      setError(null)
      try {
        const updated = await api.setSupportStatus(token, item.id, 'resolved')
        setItems(items.map((i) => (i.id === updated.id ? updated : i)))
      } catch (err) {
        setError(msg(err, t))
      }
    },
    [items, setItems, t],
  )

  return (
    <Card className="p-6">
      <CardHeading icon={<LifeBuoy className="size-5" />} title={t('Pesan Support')} description={t('Pesan dari tombol Hubungi Support di halaman login')} />
      <div className="mt-5 space-y-3">
        {error && <Alert variant="error">{error}</Alert>}
        {items === null ? (
          <p className="py-6 text-center text-sm text-gray-500">{t('Memuat pesan...')}</p>
        ) : items.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-gray-500">
            <ShieldCheck className="size-4" aria-hidden /> {t('Belum ada pesan masuk.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-gray-200 text-xs text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-3 font-medium">{t('Pelapor')}</th>
                  <th scope="col" className="px-3 py-3 font-medium">{t('Email')}</th>
                  <th scope="col" className="px-3 py-3 font-medium">{t('Pesan')}</th>
                  <th scope="col" className="px-3 py-3 font-medium">{t('Tanggal')}</th>
                  <th scope="col" className="px-3 py-3 font-medium">{t('Status')}</th>
                  <th scope="col" className="px-3 py-3 font-medium">{t('Aksi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visibleItems.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className="px-3 py-4 font-medium text-gray-900">{i.name}</td>
                    <td className="px-3 py-4 text-gray-600">{i.email}</td>
                    <td className="max-w-md whitespace-pre-wrap break-words px-3 py-4 text-gray-700">{i.message}</td>
                    <td className="whitespace-nowrap px-3 py-4 text-gray-500">{formatRelative(i.created_at)}</td>
                    <td className="px-3 py-4">
                      <Badge tone={i.status === 'new' ? 'blue' : 'green'}>
                        {t(i.status === 'new' ? 'Baru' : 'Selesai')}
                      </Badge>
                    </td>
                    <td className="px-3 py-4">
                      {i.status === 'new' && (
                        <Button variant="outline" size="sm" onClick={() => void resolve(i)}>
                          {t('Tandai selesai')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination page={currentPage} pageCount={pageCount} onPageChange={setPage} />
          </div>
        )}
      </div>
    </Card>
  )
}

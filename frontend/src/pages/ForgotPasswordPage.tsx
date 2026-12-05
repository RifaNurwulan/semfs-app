import { Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthShell } from '../components/layout/AuthShell'
import { Alert } from '../components/ui/alert'
import { Button } from '../components/ui/button'
import { Field, Input } from '../components/ui/input'
import { api, ApiError } from '../lib/api'
import { EMAIL_RE } from '../lib/validation'
import { useTranslation } from '../lib/i18n'


export default function ForgotPasswordPage() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [doneMessage, setDoneMessage] = useState<string | null>(null)

  const emailError = touched && !EMAIL_RE.test(email.trim()) ? t('Masukkan email yang valid') : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    setError(null)
    if (!EMAIL_RE.test(email.trim())) return

    setSubmitting(true)
    try {
      const res = await api.forgotPassword(email.trim())
      setDoneMessage(t(res.message))
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t('Terjadi kesalahan. Coba lagi.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthShell title={t('Lupa Password')} subtitle={t('Masukkan email akun Anda, kami kirimkan tautan untuk membuat password baru')}>
      {doneMessage ? (
        <div className="space-y-5">
          <Alert variant="success">{doneMessage}</Alert>
          <p className="text-sm text-gray-600">
            {t('Periksa kotak masuk (dan folder spam) email Anda. Tautan hanya berlaku sementara dan hanya bisa dipakai satu kali.')}
          </p>
          <Button variant="outline" className="w-full" onClick={() => setDoneMessage(null)}>
            {t('Kirim ulang tautan')}
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {error && <Alert variant="error">{error}</Alert>}
          <Field label={t('Email')} htmlFor="email" error={emailError}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder={t('nama@perusahaan.com')}
              icon={<Mail className="size-5" aria-hidden />}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              invalid={!!emailError}
            />
          </Field>
          <Button type="submit" loading={submitting} className="w-full">
            {submitting ? t('Mengirim...') : t('Kirim Tautan Reset')}
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-gray-600">
        <Link to="/login" className="font-medium text-emerald-600 hover:text-emerald-700">
          {t('Kembali ke halaman login')}
        </Link>
      </p>
    </AuthShell>
  )
}

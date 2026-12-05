import { Button } from './button'
import { useTranslation } from '../../lib/i18n'

export const TABLE_PAGE_SIZE = 10

interface TablePaginationProps {
  page: number
  pageCount: number
  onPageChange: (page: number) => void
  disabled?: boolean
}

export function TablePagination({ page, pageCount, onPageChange, disabled = false }: TablePaginationProps) {
  const { t } = useTranslation()

  if (pageCount <= 1) return null

  return (
    <nav
      aria-label={t('Navigasi halaman tabel')}
      className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500"
    >
      <span>{t('Halaman')} {page} / {pageCount}</span>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(page - 1)}
          disabled={disabled || page <= 1}
        >
          {t('Sebelumnya')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(page + 1)}
          disabled={disabled || page >= pageCount}
        >
          {t('Berikutnya')}
        </Button>
      </div>
    </nav>
  )
}

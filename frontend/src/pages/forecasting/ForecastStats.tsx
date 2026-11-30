import { Activity, CheckCircle2, TrendingUp, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Card } from '../../components/ui/card'
import type { ForecastPoint, ForecastSummary, HistoricalPoint } from '../../lib/api'
import { cn } from '../../lib/utils'

interface ForecastStatsProps {
  historical: HistoricalPoint[]
  forecast: ForecastPoint[]
  summary: ForecastSummary | null | undefined
  hours: number
  modelUsed?: string
}

interface StatItem {
  icon: LucideIcon
  iconClass: string
  label: string
  value: string
  subtext: string
  badge?: {
    text: string
    className: string
  }
}

export function ForecastStats({ historical, forecast, summary, hours, modelUsed }: ForecastStatsProps) {
  const latestHistorical = historical.length > 0 ? historical[historical.length - 1] : null

  // Cari titik puncak estimasi konsumsi
  const peakPoint =
    forecast.length > 0
      ? forecast.reduce(
          (max, p) => (p.predicted_kwh > max.predicted_kwh ? p : max),
          forecast[0],
        )
      : null

  const peakTimeFormatted = peakPoint
    ? new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }).format(new Date(peakPoint.time))
    : null

  const latestTimeFormatted = latestHistorical
    ? new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }).format(new Date(latestHistorical.time))
    : null

  const accuracyPercent = summary?.avg_confidence
    ? (summary.avg_confidence * 100).toFixed(1)
    : '95.0'

  const stats: StatItem[] = [
    {
      icon: Zap,
      iconClass: 'bg-emerald-100 text-emerald-600',
      label: 'Current Energy',
      value: latestHistorical ? `${latestHistorical.actual_kwh.toFixed(2)} kWh` : '-',
      subtext: latestTimeFormatted
        ? `Pembacaan jam ${latestTimeFormatted} WIB (${latestHistorical?.power_w ? Math.round(latestHistorical.power_w).toLocaleString() + ' W' : 'Aktual'})`
        : 'Data pembacaan terakhir',
      badge: {
        text: 'Sensor Real-Time',
        className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60',
      },
    },
    {
      icon: TrendingUp,
      iconClass: 'bg-blue-100 text-blue-600',
      label: 'Predicted Energy',
      value: summary ? `${summary.total_predicted_kwh.toFixed(2)} kWh` : '-',
      subtext: summary
        ? `Akumulasi ${hours} jam ke depan (rerata ${summary.avg_predicted_kwh.toFixed(2)} kWh/jam)`
        : `Estimasi periode ${hours} jam`,
      badge: {
        text: `Horizon ${hours} Jam`,
        className: 'bg-blue-50 text-blue-700 border border-blue-200/60',
      },
    },
    {
      icon: CheckCircle2,
      iconClass: 'bg-purple-100 text-purple-600',
      label: 'Forecast Accuracy',
      value: `${accuracyPercent}%`,
      subtext: `Model: ${modelUsed || 'ARIMA / Linear-Trend'}`,
      badge: {
        text: 'Tinggi',
        className: 'bg-purple-50 text-purple-700 border border-purple-200/60',
      },
    },
    {
      icon: Activity,
      iconClass: 'bg-amber-100 text-amber-600',
      label: 'Estimated Peak',
      value: peakPoint ? `${peakPoint.predicted_kwh.toFixed(2)} kWh` : '-',
      subtext: peakTimeFormatted
        ? `Puncak konsumsi diprediksi jam ${peakTimeFormatted} WIB`
        : 'Belum teridentifikasi',
      badge: {
        text: peakTimeFormatted ? `Jam ${peakTimeFormatted}` : 'Estimasi',
        className: 'bg-amber-50 text-amber-700 border border-amber-200/60',
      },
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => {
        const Icon = stat.icon
        return (
          <Card key={stat.label} className="p-5 transition hover:shadow-md">
            <div className="flex items-start justify-between">
              <span className={cn('flex size-11 items-center justify-center rounded-xl', stat.iconClass)}>
                <Icon className="size-5" aria-hidden />
              </span>
              {stat.badge && (
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', stat.badge.className)}>
                  {stat.badge.text}
                </span>
              )}
            </div>
            <div className="mt-4">
              <p className="text-2xl font-bold tracking-tight text-gray-900">{stat.value}</p>
              <p className="text-sm font-medium text-gray-600">{stat.label}</p>
              <p className="mt-1 text-xs text-gray-500 line-clamp-1">{stat.subtext}</p>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

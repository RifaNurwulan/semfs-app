export type Role = 'admin' | 'operator' | 'viewer'
export type EmploymentStatus = 'tetap' | 'kontrak' | 'magang' | 'lainnya'
export type Severity = 'info' | 'warning' | 'critical'

export interface User {
  id: number
  username: string
  email: string
  role: Role
  employment_status: EmploymentStatus | null
  department: string | null
  created_at: string
  has_avatar: boolean
  avatar_updated_at: string | null
}

export interface LoginResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}

export interface UpdateProfilePayload {
  username?: string
  email?: string
  current_password?: string
  new_password?: string
}

export interface HealthResponse {
  status: string
  database: string
}

export interface NotificationItem {
  id: number
  type: string
  severity: Severity
  title: string
  message: string | null
  device_id: string | null
  created_at: string
  read: boolean
}

export interface SupportRequest {
  id: number
  name: string
  email: string
  message: string
  status: 'new' | 'resolved'
  created_at: string
  resolved_at: string | null
}

export interface NewUserPayload {
  username: string
  email: string
  password: string
  employment_status?: EmploymentStatus | null
  department?: string | null
}

export type DeviceStatus = 'online' | 'offline' | 'error'
export type ModbusRegisterType = 'holding' | 'input'
export type ModbusDataType = 'int16' | 'uint16' | 'int32' | 'uint32' | 'float32' | 'float64'

export interface MeterRegister {
  key: string
  parameter: string
  unit: string
  register_type: ModbusRegisterType
  address: number
  data_type: ModbusDataType
  byte_order: 'big' | 'little'
  word_order: 'big' | 'little'
  scale_factor: number
}

export interface Device {
  id: number
  device_id: string
  device_name: string | null
  ip_address: string
  port: number
  virtual_id: number | null
  register_address: number | null
  register_map: Record<string, number>
  register_config: MeterRegister[]
  location: string | null
  status: DeviceStatus
  last_seen_at: string | null
  enabled: boolean
  power_limit_w: number | null
  created_at: string
  uptime_24h: number | null
}

export interface DevicePayload {
  device_name: string | null
  ip_address: string
  port: number
  virtual_id: number
  register_config: MeterRegister[]
  location: string | null
  power_limit_w: number | null
  enabled: boolean
}

export type MonitoringPeriod = 'live' | '1h' | '24h' | '7d' | 'custom'

export interface MonitoringPoint {
  time: string
  avg_power_w: number | null
  avg_current_a: number | null
  avg_voltage_v: number | null
  peak_power_w: number | null
  avg_power_factor: number | null
  avg_metric_value: number | null
  peak_metric_value: number | null
  sample_count: number
}

export interface MonitoringDevicePoint {
  device_id: string
  device_name: string | null
  time: string
  daya: number | null
  arus: number | null
  tegangan: number | null
  power_factor: number | null
  metric_value: number | null
}

export interface MonitoringDailyEnergyPoint {
  time: string
  energy_kwh: number
}

export interface MonitoringDeviceDailyEnergyPoint extends MonitoringDailyEnergyPoint {
  device_id: string
  device_name: string | null
}

export interface MonitoringDeviceConsumption {
  device_id: string
  device_name: string | null
  consumption_kwh: number
}

export interface MonitoringDeviceReading {
  device_id: string
  device_name: string | null
  location: string | null
  status: DeviceStatus
  enabled: boolean
  time: string | null
  arus: number | null
  tegangan: number | null
  daya: number | null
  energy: number | null
  v_r_v: number | null
  v_s_v: number | null
  v_t_v: number | null
  v_rn_v: number | null
  v_sn_v: number | null
  v_tn_v: number | null
  i_r_a: number | null
  i_s_a: number | null
  i_t_a: number | null
  i_n_a: number | null
  p_total_kw: number | null
  q_total_kvar: number | null
  s_total_kva: number | null
  power_factor: number | null
  frequency_hz: number | null
  kwh_del: number | null
  kwh_rec: number | null
  kvarh_del: number | null
  kvarh_rec: number | null
  kvah_del: number | null
  register_values: Record<string, number> | null
  register_config: MeterRegister[]
}

export interface MonitoringSummary {
  period: MonitoringPeriod
  total_energy_kwh: number
  price_per_kwh: number
  estimated_cost: number
  avg_power_w: number
  peak_power_w: number
  points: MonitoringPoint[]
  device_points: MonitoringDevicePoint[]
  daily_energy: MonitoringDailyEnergyPoint[]
  device_daily_energy: MonitoringDeviceDailyEnergyPoint[]
  device_consumption: MonitoringDeviceConsumption[]
  devices: MonitoringDeviceReading[]
}

export interface EnergyTariff {
  price_per_kwh: number
}

export type ExportFormat = 'csv' | 'json' | 'pdf'

export interface ExportHistoryItem {
  id: number
  format: ExportFormat
  period_start: string | null
  period_end: string | null
  device_id: string | null
  filename: string | null
  row_count: number
  status: 'success' | 'failed'
  exported_at: string
  performed_by: string | null
}

export interface ExportSummaryDevice {
  device_id: string
  device_name: string | null
  location: string | null
  sample_count: number
  avg_power_w: number | null
  peak_power_w: number | null
  avg_voltage_v: number | null
  avg_current_a: number | null
  avg_power_factor: number | null
  energy_kwh: number
  cost: number
}

export interface ExportSummary {
  period_start: string
  period_end: string
  device_id: string | null
  price_per_kwh: number
  total_energy_kwh: number
  total_cost: number
  total_samples: number
  devices: ExportSummaryDevice[]
  generated_at: string
}

export interface SystemSettings {
  timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura' | 'UTC'
  language: 'id' | 'en'
  poll_interval_seconds: number
  updated_at: string
}

export interface AnomalyItem {
  id: number
  device_id: string
  detected_at: string
  anomaly_type: string | null
  severity: 'low' | 'medium' | 'high'
  description: string | null
  is_notified: boolean
}

export interface TrainingStatus {
  device_id: string
  status: 'idle' | 'queued' | 'running' | 'completed' | 'failed'
  error?: string | null
  generated_at?: string
}

export interface ProbeResult {
  ok: boolean
  message: string
  arus: number | null
  tegangan: number | null
  daya: number | null
}

export interface AuditLog {
  id: number
  at: string
  username: string | null
  action: string
  entity: string | null
  entity_id: string | null
  detail: string | null
  ip: string | null
}

export interface AuditLogList {
  items: AuditLog[]
  next_before_id: number | null
}

export interface RestoreResult {
  created: number
  updated: number
  message: string
}

export interface NotificationList {
  items: NotificationItem[]
  unread_count: number
}

export interface HistoricalPoint {
  time: string
  actual_kwh: number
  power_w?: number | null
}

export interface ForecastPoint {
  time: string
  predicted_kwh: number
  confidence: number
  model_used: string
}

export interface ForecastSummary {
  total_actual_kwh: number
  avg_actual_kwh: number
  total_predicted_kwh: number
  avg_predicted_kwh: number
  avg_confidence: number
}

export interface ForecastResponse {
  device_id: string
  model_used: string | null
  metrics: Record<string, { mape: number }> | null
  training_data_source: string | null
  price_per_kwh: number
  actual: Array<{ time: string; value: number }>
  predictions: Array<{
    forecast_time: string
    predicted_value: number
    confidence: number | null
    model_used: string
  }>
  metric: string
}

export interface ExportParams {
  start: string // contoh: 2026-12-01T00:00:00 (dianggap WIB)
  end: string
  deviceId?: string
}

export interface ReportDevice {
  device_id: string
  device_name: string | null
  location: string | null
  sample_count: number
  avg_power_w: number | null
  peak_power_w: number | null
  avg_voltage_v: number | null
  avg_current_a: number | null
  avg_power_factor: number | null
  energy_kwh: number
  cost: number
}

export interface ReportSummary {
  period_start: string
  period_end: string
  device_id: string | null
  price_per_kwh: number
  total_energy_kwh: number
  total_cost: number
  total_samples: number
  devices: ReportDevice[]
  generated_at: string
}

function exportQuery(p: ExportParams, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ start_time: p.start, end_time: p.end, ...extra })
  if (p.deviceId) q.set('device_id', p.deviceId)
  return q.toString()
}

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://127.0.0.1:8000'

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}



let unauthorizedHandler: (() => void) | null = null
export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler
}

interface RequestOptions {
  method?: string

  body?: unknown

  rawBody?: Blob
  token?: string | null
  responseType?: 'json' | 'blob'
}

async function request<T>(
  path: string,
  { method = 'GET', body, rawBody, token, responseType = 'json' }: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (rawBody) headers['Content-Type'] = rawBody.type || 'application/octet-stream'
  else if (body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
    })
  } catch {
    throw new ApiError('Tidak dapat terhubung ke server. Pastikan API sudah berjalan.', 0)
  }

  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null)
    const detail = (data as { detail?: unknown } | null)?.detail
    const message =
      typeof detail === 'string'
        ? detail
        : res.status === 422
          ? 'Data yang dikirim tidak valid. Periksa kembali isian Anda.'
          : 'Terjadi kesalahan pada server.'
    if (res.status === 401 && token) unauthorizedHandler?.()
    throw new ApiError(message, res.status)
  }

  return (responseType === 'blob' ? await res.blob() : await res.json()) as T
}

export const api = {
  legacyExportHistory: (token: string, limit = 20) =>
    request<ExportHistoryItem[]>(`/export/history?limit=${limit}`, { token }),
  reportSummary: (token: string, params: ExportParams) =>
    request<ReportSummary>(`/export/report?${exportQuery(params)}`, { token }),
  downloadExport: (token: string, format: ExportFormat, params: ExportParams) =>
    request<Blob>(
      format === 'pdf'
        ? `/export/report.pdf?${exportQuery(params)}`
        : `/export/data?${exportQuery(params, { format })}`,
      { token, responseType: 'blob' },
    ),
  login: (username: string, password: string) =>
    request<LoginResponse>('/auth/login', { method: 'POST', body: { username, password } }),
  logout: (token: string) => request<{ message: string }>('/auth/logout', { method: 'POST', token }),
  me: (token: string) => request<User>('/auth/me', { token }),
  updateProfile: (token: string, payload: UpdateProfilePayload) =>
    request<User>('/auth/me', { method: 'PUT', body: payload, token }),
  health: () => request<HealthResponse>('/health'),

  register: (payload: NewUserPayload) => request<User>('/auth/register', { method: 'POST', body: payload }),
  verifyEmail: (email: string, code: string) =>
    request<{ message: string }>('/auth/verify-email', { method: 'POST', body: { email, code } }),
  resendVerification: (email: string) =>
    request<{ message: string }>('/auth/resend-verification', { method: 'POST', body: { email } }),
  listUsers: (token: string) => request<User[]>('/users', { token }),
  createUser: (
    token: string,
    payload: NewUserPayload & {
      role: Role
      employment_status: User['employment_status']
      department: string | null
    },
  ) =>
    request<User>('/users', { method: 'POST', body: payload, token }),
  changeRole: (token: string, id: number, role: Role) =>
    request<User>(`/users/${id}/role`, { method: 'PATCH', body: { role }, token }),

  listDevices: (token: string) => request<Device[]>('/devices', { token }),
  monitoringSummary: (
    token: string,
    period: MonitoringPeriod,
    deviceId?: string,
    startTime?: string,
    endTime?: string,
    metricKey = 'daya',
  ) => {
    const query = new URLSearchParams({ period })
    if (deviceId) query.set('device_id', deviceId)
    if (startTime) query.set('start_time', startTime)
    if (endTime) query.set('end_time', endTime)
    query.set('metric_key', metricKey)
    return request<MonitoringSummary>(`/monitoring/summary?${query}`, { token })
  },
  systemSettings: (token: string) => request<SystemSettings>('/settings', { token }),
  updateSystemSettings: (
    token: string,
    settings: Pick<SystemSettings, 'timezone' | 'language' | 'poll_interval_seconds'>,
  ) => request<SystemSettings>('/settings', { method: 'PUT', body: settings, token }),
  forecast: (token: string, deviceId: string, horizon: number, metric: string) => {
    const query = new URLSearchParams({ device_id: deviceId, horizon: String(horizon), metric })
    return request<ForecastResponse>(`/forecasting?${query}`, { token })
  },
  requestForecastTraining: (token: string, deviceId: string, horizon: number, metric: string) =>
    request<{ device_id: string; status: 'queued'; horizon: number; metric: string }>('/forecasting/train', {
      method: 'POST',
      body: { device_id: deviceId, horizon, metric },
      token,
    }),
  forecastTrainingStatus: (token: string, deviceId: string, metric: string) =>
    request<TrainingStatus>(`/forecasting/training/${encodeURIComponent(deviceId)}?metric=${encodeURIComponent(metric)}`, { token }),
  simulateEfficiency: (token: string, deviceIds: string[], startTime?: string, endTime?: string) => {
    const q = new URLSearchParams()
    deviceIds.forEach((id) => q.append('device_ids', id))
    if (startTime) q.set('start_time', startTime)
    if (endTime) q.set('end_time', endTime)
    return request<{
      baseline_energy_kwh: number
      simulated_energy_kwh: number
      saved_energy_kwh: number
      saved_percent: number
      baseline_cost_idr: number
      simulated_cost_idr: number
      saved_cost_idr: number
      price_per_kwh: number
      items: Array<{ device_id: string; device_name: string | null; energy_kwh: number; avg_power_w: number; simulated_off: boolean; simulated_energy_kwh: number; cost_idr: number; simulated_cost_idr: number }>
    }>(`/simulation/efficiency?${q}`, { token })
  },
  anomalies: (token: string, deviceId?: string, startTime?: string, endTime?: string) => {
    const query = new URLSearchParams()
    if (deviceId) query.set('device_id', deviceId)
    if (startTime) query.set('start_time', startTime)
    if (endTime) query.set('end_time', endTime)
    return request<AnomalyItem[]>(`/anomalies?${query}`, { token })
  },
  detectAnomalies: (token: string, deviceId?: string, startTime?: string, endTime?: string) => {
    const query = new URLSearchParams()
    if (deviceId) query.set('device_id', deviceId)
    if (startTime) query.set('start_time', startTime)
    if (endTime) query.set('end_time', endTime)
    return request<{ created: number; items: AnomalyItem[] }>(`/anomalies/detect?${query}`, {
      method: 'POST',
      token,
    })
  },
  exportEnergy: (
    token: string,
    format: 'csv' | 'json' | 'pdf',
    startTime: string,
    endTime: string,
    deviceId?: string,
    metrics: string[] = ['energy', 'tegangan', 'arus'],
  ) => {
    const query = new URLSearchParams({ start_time: startTime, end_time: endTime })
    if (deviceId) query.set('device_id', deviceId)
    metrics.forEach((metric) => query.append('metrics', metric))
    return request<Blob>(`/exports/energy.${format}?${query}`, { token, responseType: 'blob' })
  },
  exportSummary: (token: string, startTime: string, endTime: string, deviceId?: string) => {
    const query = new URLSearchParams({ start_time: startTime, end_time: endTime })
    if (deviceId) query.set('device_id', deviceId)
    return request<ExportSummary>(`/exports/summary?${query}`, { token })
  },
  exportHistory: (token: string, limit = 10, offset = 0) =>
    request<ExportHistoryItem[]>(`/exports/history?limit=${limit}&offset=${offset}`, { token }),
  createDevice: (token: string, payload: DevicePayload & { device_id: string }) =>
    request<Device>('/devices', { method: 'POST', body: payload, token }),
  updateDevice: (token: string, deviceId: string, payload: Partial<DevicePayload>) =>
    request<Device>(`/devices/${encodeURIComponent(deviceId)}`, { method: 'PUT', body: payload, token }),
  deleteDevice: (token: string, deviceId: string, purge: boolean) =>
    request<{ message: string }>(`/devices/${encodeURIComponent(deviceId)}?purge=${purge}`, { method: 'DELETE', token }),
  testDevice: (token: string, deviceId: string) =>
    request<ProbeResult>(`/devices/${encodeURIComponent(deviceId)}/test`, { method: 'POST', token }),

  auditLogs: (token: string, opts: { beforeId?: number | null; action?: string; limit?: number } = {}) => {
    const q = new URLSearchParams({ limit: String(opts.limit ?? 10) })
    if (opts.beforeId) q.set('before_id', String(opts.beforeId))
    if (opts.action) q.set('action', opts.action)
    return request<AuditLogList>(`/maintenance/audit-logs?${q}`, { token })
  },
  energyTariff: (token: string) => request<EnergyTariff>('/maintenance/energy-tariff', { token }),
  updateEnergyTariff: (token: string, pricePerKwh: number) =>
    request<EnergyTariff>('/maintenance/energy-tariff', {
      method: 'PUT',
      body: { price_per_kwh: pricePerKwh },
      token,
    }),
  backupConfig: (token: string) => request<Blob>('/maintenance/backup', { token, responseType: 'blob' }),
  restoreConfig: (token: string, file: Blob) =>
    request<RestoreResult>('/maintenance/restore', { method: 'POST', rawBody: file, token }),

  sendSupport: (payload: { name: string; email: string; message: string }) =>
    request<{ message: string }>('/support', { method: 'POST', body: payload }),
  listSupport: (token: string) => request<SupportRequest[]>('/support?limit=50', { token }),
  setSupportStatus: (token: string, id: number, status: 'resolved') =>
    request<SupportRequest>(`/support/${id}`, { method: 'PATCH', body: { status }, token }),

  forgotPassword: (email: string) =>
    request<{ message: string }>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token: string, newPassword: string) =>
    request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: { token, new_password: newPassword },
    }),

  uploadAvatar: (token: string, image: Blob) =>
    request<User>('/auth/me/avatar', { method: 'PUT', rawBody: image, token }),
  getAvatar: (token: string) => request<Blob>('/auth/me/avatar', { token, responseType: 'blob' }),
  deleteAvatar: (token: string) => request<User>('/auth/me/avatar', { method: 'DELETE', token }),

  notifications: (token: string, limit = 20) =>
    request<NotificationList>(`/notifications?limit=${limit}`, { token }),
  markNotificationRead: (token: string, id: number) =>
    request<{ message: string }>(`/notifications/${id}/read`, { method: 'POST', token }),
  markAllNotificationsRead: (token: string) =>
    request<{ message: string }>('/notifications/read-all', { method: 'POST', token }),

  getForecast: (token: string, deviceId?: string, hours = 6) => {
    const q = new URLSearchParams({ hours: String(hours) })
    if (deviceId) q.set('device_id', deviceId)
    return request<ForecastResponse>(`/forecasting?${q}`, { token })
  },
  generateForecast: (token: string, deviceId?: string, hours = 6) => {
    const q = new URLSearchParams({ hours: String(hours) })
    if (deviceId) q.set('device_id', deviceId)
    return request<ForecastResponse>(`/forecasting/generate?${q}`, { method: 'POST', token })
  },
}

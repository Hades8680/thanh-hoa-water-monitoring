import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Cpu, Eye, MapPin, Plus, ShieldAlert, WifiOff, Wrench, X } from 'lucide-react';
import { apiClient, formatDateTime, formatShortDate } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { MAINTENANCE_STATUS_LABELS, MAINTENANCE_TYPE_LABELS } from '../utils/labels';

export function DevicesOpsPage() {
  const [tab, setTab] = useState<'devices' | 'tickets'>('devices');
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [detailDevice, setDetailDevice] = useState<any | null>(null);
  const [calDevice, setCalDevice] = useState<any | null>(null);
  const [calDate, setCalDate] = useState(new Date().toISOString().slice(0, 10));
  const [calExpiry, setCalExpiry] = useState(
    new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().slice(0, 10),
  );
  const [calNote, setCalNote] = useState('');

  const [newTicket, setNewTicket] = useState({
    deviceId: '',
    type: 'REPAIR',
    title: '',
    description: '',
    downtimeReason: '',
  });

  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['devices-overview'],
    queryFn: async () => (await apiClient.get('/devices')).data,
  });

  const { data: tickets } = useQuery({
    queryKey: ['maintenance-tickets'],
    queryFn: async () => (await apiClient.get('/devices/tickets')).data,
  });

  const createTicketMut = useMutation({
    mutationFn: async (payload: typeof newTicket) =>
      (await apiClient.post('/devices/tickets', payload)).data,
    onSuccess: () => {
      setShowTicketModal(false);
      setNewTicket({ deviceId: '', type: 'REPAIR', title: '', description: '', downtimeReason: '' });
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      queryClient.invalidateQueries({ queryKey: ['devices-overview'] });
    },
  });

  const updateTicketMut = useMutation({
    mutationFn: async (vars: { id: string; status: string }) =>
      (await apiClient.patch(`/devices/tickets/${vars.id}`, { status: vars.status })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      queryClient.invalidateQueries({ queryKey: ['devices-overview'] });
    },
  });

  const calibrateMut = useMutation({
    mutationFn: async (vars: { id: string; calibrationDate: string; calibrationExpiresAt: string; note: string }) =>
      (
        await apiClient.post(`/devices/${vars.id}/calibrate`, {
          calibrationDate: vars.calibrationDate,
          calibrationExpiresAt: vars.calibrationExpiresAt,
          note: vars.note,
        })
      ).data,
    onSuccess: () => {
      setCalDevice(null);
      setCalNote('');
      queryClient.invalidateQueries({ queryKey: ['devices-overview'] });
    },
  });

  const summary = data?.summary;
  const devices = data?.devices ?? [];
  const canManage = user?.roleMeta.canManageDevices || user?.role === 'WATER_AUTHORITY';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-xs">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Thiết bị quan trắc & Vận hành hệ thống
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi tỷ lệ hoạt động (uptime), mất tín hiệu &gt;30 phút, hạn hiệu chuẩn/kiểm định (báo trước
            30 ngày) và ticket bảo trì
          </p>
        </div>

        {canManage && (
          <button
            onClick={() => {
              if (!newTicket.deviceId && devices[0]) {
                setNewTicket((p) => ({ ...p, deviceId: devices[0].id }));
              }
              setShowTicketModal(true);
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2.5 sm:py-2 text-xs font-semibold shadow-xs shrink-0"
          >
            <Plus className="w-4 h-4" /> Tạo ticket bảo trì
          </button>
        )}
      </div>

      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
            <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500 flex justify-between gap-1">
              Tổng thiết bị <Cpu className="w-4 h-4 text-sky-600 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5 sm:mt-2">{summary.totalDevices}</div>
            <div className="text-[10px] sm:text-[11px] text-slate-500 mt-1">
              Hoạt động: <b>{summary.activeCount}</b> · Bảo trì: <b>{summary.maintenanceCount}</b>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
            <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500 flex justify-between gap-1">
              Mất tín hiệu &gt;30p <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5 sm:mt-2">{summary.signalLossCount}</div>
            <div className="mt-1">
              <StatusBadge
                tone={summary.signalLossCount === 0 ? 'GREEN' : 'YELLOW'}
                label={summary.signalLossCount === 0 ? 'Ổn định' : 'Cần kiểm tra'}
                size="xs"
                icon="wifi-off"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
            <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500">Uptime 30 ngày</div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5 sm:mt-2">
              {summary.k5AvgUptime !== null ? `${summary.k5AvgUptime}%` : '—'}
            </div>
            <div className="mt-1">
              <StatusBadge
                tone={(summary.k5AvgUptime ?? 0) >= 95 ? 'GREEN' : 'YELLOW'}
                label="Mục tiêu ≥ 95%"
                size="xs"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
            <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500 flex justify-between gap-1">
              Đo pháp lý còn hạn <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5 sm:mt-2">{summary.k6LegalPercent}%</div>
            <div className="mt-1">
              <StatusBadge
                tone={summary.k6LegalStatus}
                label={summary.k6LegalPercent < 100 ? '<100% pháp lý' : 'Đạt 100%'}
                size="xs"
              />
            </div>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
            <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500 flex justify-between gap-1">
              Cảnh báo hiệu chuẩn <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5 sm:mt-2">
              {summary.expiring30dCount + summary.expiredCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Quá hạn: <b className="text-rose-600">{summary.expiredCount}</b> · Sắp hết ≤30d:{' '}
              <b className="text-amber-700">{summary.expiring30dCount}</b>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setTab('devices')}
          className={`px-3.5 sm:px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap shrink-0 ${
            tab === 'devices'
              ? 'border-sky-600 text-sky-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Danh mục thiết bị ({devices.length})
        </button>
        <button
          onClick={() => setTab('tickets')}
          className={`px-3.5 sm:px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap shrink-0 ${
            tab === 'tickets'
              ? 'border-sky-600 text-sky-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Ticket bảo trì ({tickets?.length ?? 0})
        </button>
      </div>

      {/* Tab 1: Device Registry */}
      {tab === 'devices' && (
        <>
          {/* Mobile Device Cards (< md) */}
          <div className="md:hidden space-y-2.5">
            {isLoading ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
                Đang tải danh mục thiết bị...
              </div>
            ) : (
              devices.map((d: any) => (
                <div
                  key={d.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm">{d.serialNumber}</span>
                        {d.isLegalDevice && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                            Pháp lý
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{d.model}</div>
                    </div>
                    <StatusBadge
                      tone={
                        d.status === 'ACTIVE'
                          ? 'GREEN'
                          : d.status === 'SIGNAL_LOSS'
                            ? 'YELLOW'
                            : 'INFO'
                      }
                      label={
                        d.status === 'ACTIVE'
                          ? 'Hoạt động'
                          : d.status === 'SIGNAL_LOSS'
                            ? `Mất TH (${d.minsSinceHeartbeat ?? '?'}p)`
                            : 'Bảo trì'
                      }
                      size="xs"
                      icon={d.status === 'SIGNAL_LOSS' ? 'wifi-off' : d.status === 'MAINTENANCE' ? 'wrench' : 'auto'}
                    />
                  </div>

                  <div className="rounded-lg bg-slate-50 px-3 py-2 space-y-0.5">
                    <div className="font-semibold text-slate-800">
                      {d.station.code} · {d.station.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {d.station.plant.utility.name} · {d.station.area.name}
                    </div>
                  </div>

                  {d.lastSignalLossReason && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      Lý do: {d.lastSignalLossReason}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                      <div className="text-slate-400">Uptime 30 ngày</div>
                      <div
                        className={`font-bold text-xs tabular-nums mt-0.5 ${
                          d.uptimePercent30d >= 95
                            ? 'text-emerald-700'
                            : d.uptimePercent30d > 0
                              ? 'text-amber-700'
                              : 'text-slate-400'
                        }`}
                      >
                        {d.station.status === 'NO_DATA' ? 'Chưa truyền' : `${d.uptimePercent30d}%`}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                      <div className="text-slate-400">Hết hạn kiểm định</div>
                      <div className="font-semibold text-slate-800 tabular-nums mt-0.5">
                        {formatShortDate(d.calibrationExpiresAt)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <div>
                      {d.calibrationStatus === 'EXPIRED' ? (
                        <StatusBadge
                          tone="RED"
                          label={`Quá hạn ${Math.abs(d.daysUntilCalibration)} ngày`}
                          size="xs"
                        />
                      ) : d.calibrationStatus === 'EXPIRING_30D' ? (
                        <StatusBadge
                          tone="YELLOW"
                          label={`Còn ${d.daysUntilCalibration} ngày`}
                          size="xs"
                        />
                      ) : (
                        <StatusBadge
                          tone="GREEN"
                          label={`Còn ${d.daysUntilCalibration} ngày`}
                          size="xs"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDetailDevice(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 active:bg-slate-100"
                      >
                        <Eye className="w-3.5 h-3.5" /> Xem
                      </button>
                      {user?.role === 'OPERATOR' && (
                        <button
                          type="button"
                          onClick={() => setCalDevice(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 active:bg-sky-100"
                        >
                          <Wrench className="w-3.5 h-3.5" /> Gia hạn
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Device Table (>= md) */}
          <div className="hidden md:block rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                  <th className="py-3 px-4">Thiết bị / Serial</th>
                  <th className="py-3 px-4">Trạm & Đơn vị</th>
                  <th className="py-3 px-4">Kết nối & Lý do mất DL</th>
                  <th className="py-3 px-4">Uptime 30d</th>
                  <th className="py-3 px-4">Hiệu chuẩn / Kiểm định</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Đang tải danh mục thiết bị...
                    </td>
                  </tr>
                ) : (
                  devices.map((d: any) => (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{d.serialNumber}</div>
                        <div className="text-[11px] text-slate-500">{d.model}</div>
                        {d.isLegalDevice && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                            Thiết bị đo pháp lý
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">
                          {d.station.code} · {d.station.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {d.station.plant.utility.name} · {d.station.area.name}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge
                          tone={
                            d.status === 'ACTIVE'
                              ? 'GREEN'
                              : d.status === 'SIGNAL_LOSS'
                                ? 'YELLOW'
                                : 'INFO'
                          }
                          label={
                            d.status === 'ACTIVE'
                              ? 'Hoạt động'
                              : d.status === 'SIGNAL_LOSS'
                                ? `Mất tín hiệu (${d.minsSinceHeartbeat ?? '?'}p)`
                                : 'Đang bảo trì'
                          }
                          size="xs"
                          icon={d.status === 'SIGNAL_LOSS' ? 'wifi-off' : d.status === 'MAINTENANCE' ? 'wrench' : 'auto'}
                        />
                        {d.lastSignalLossReason && (
                          <div className="text-[11px] text-slate-500 mt-1 max-w-xs">
                            Lý do: {d.lastSignalLossReason}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Tín hiệu cuối: {formatDateTime(d.lastHeartbeatAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-bold tabular-nums">
                        <span
                          className={
                            d.uptimePercent30d >= 95
                              ? 'text-emerald-700'
                              : d.uptimePercent30d > 0
                                ? 'text-amber-700'
                                : 'text-slate-400'
                          }
                        >
                          {d.station.status === 'NO_DATA' ? 'Chưa truyền' : `${d.uptimePercent30d}%`}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="tabular-nums text-slate-700 font-medium">
                          Hết hạn: {formatShortDate(d.calibrationExpiresAt)}
                        </div>
                        <div className="mt-1">
                          {d.calibrationStatus === 'EXPIRED' ? (
                            <StatusBadge
                              tone="RED"
                              label={`Quá hạn ${Math.abs(d.daysUntilCalibration)} ngày`}
                              size="xs"
                            />
                          ) : d.calibrationStatus === 'EXPIRING_30D' ? (
                            <StatusBadge
                              tone="YELLOW"
                              label={`Còn ${d.daysUntilCalibration} ngày (≤30d)`}
                              size="xs"
                            />
                          ) : (
                            <StatusBadge
                              tone="GREEN"
                              label={`Còn ${d.daysUntilCalibration} ngày`}
                              size="xs"
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailDevice(d)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 transition"
                          >
                            <Eye className="w-3 h-3" /> Xem
                          </button>
                          {user?.role === 'OPERATOR' && (
                            <button
                              type="button"
                              onClick={() => setCalDevice(d)}
                              className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 transition"
                            >
                              <Wrench className="w-3 h-3" /> Gia hạn HC
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {/* Tab 2: Maintenance Tickets */}
      {tab === 'tickets' && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
          {(tickets ?? []).map((t: any) => (
            <div key={t.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-slate-900">{t.code}</span>
                  <StatusBadge
                    tone={t.status === 'RESOLVED' ? 'GREEN' : t.status === 'IN_PROGRESS' ? 'INFO' : 'YELLOW'}
                    label={
                      t.status === 'RESOLVED'
                        ? 'Hoàn thành'
                        : t.status === 'IN_PROGRESS'
                          ? 'Đang xử lý'
                          : 'Mở'
                    }
                    size="xs"
                  />
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                    {MAINTENANCE_TYPE_LABELS[t.type] || t.type}
                  </span>
                </div>
                <div className="font-semibold text-slate-800">{t.title}</div>
                <div className="text-slate-500">{t.description}</div>
                <div className="text-[11px] text-slate-400">
                  Thiết bị: <b>{t.device?.serialNumber}</b> · Trạm: <b>{t.station?.code}</b> · Tạo
                  lúc: {formatDateTime(t.createdAt)}
                </div>
              </div>

              {canManage && t.status !== 'RESOLVED' && (
                <div className="flex items-center gap-2 shrink-0">
                  {t.status === 'OPEN' && (
                    <button
                      onClick={() => updateTicketMut.mutate({ id: t.id, status: 'IN_PROGRESS' })}
                      className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-700 font-semibold hover:bg-sky-100"
                    >
                      Bắt đầu xử lý
                    </button>
                  )}
                  <button
                    onClick={() => updateTicketMut.mutate({ id: t.id, status: 'RESOLVED' })}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                  >
                    Đóng ticket
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create Ticket Modal */}
      {showTicketModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              createTicketMut.mutate(newTicket);
            }}
            className="bg-white rounded-xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-3 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">Tạo ticket bảo trì / xử lý kết nối</h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Thiết bị</label>
              <select
                required
                value={newTicket.deviceId}
                onChange={(e) => setNewTicket((p) => ({ ...p, deviceId: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {devices.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.serialNumber} — {d.station.code} ({d.station.name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Loại ticket</label>
              <select
                value={newTicket.type}
                onChange={(e) => setNewTicket((p) => ({ ...p, type: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="SIGNAL_LOSS">Mất tín hiệu / Kết nối</option>
                <option value="CALIBRATION">Hiệu chuẩn / Kiểm định</option>
                <option value="REPAIR">Sửa chữa cảm biến</option>
                <option value="ROUTINE">Bảo trì định kỳ</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tiêu đề</label>
              <input
                required
                value={newTicket.title}
                onChange={(e) => setNewTicket((p) => ({ ...p, title: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lý do mất dữ liệu / gián đoạn</label>
              <input
                value={newTicket.downtimeReason}
                onChange={(e) => setNewTicket((p) => ({ ...p, downtimeReason: e.target.value }))}
                placeholder="VD: Mất điện lưới / Lỗi modem 4G..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mô tả chi tiết</label>
              <textarea
                required
                rows={3}
                value={newTicket.description}
                onChange={(e) => setNewTicket((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowTicketModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={createTicketMut.isPending}
                className="px-4 py-2 rounded-lg bg-sky-600 text-white font-semibold"
              >
                Tạo ticket
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Renew Calibration Modal */}
      {calDevice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Cập nhật hạn hiệu chuẩn/kiểm định — {calDevice.serialNumber}
            </h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Ngày hiệu chuẩn</label>
              <input
                type="date"
                value={calDate}
                onChange={(e) => setCalDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Ngày hết hạn mới</label>
              <input
                type="date"
                value={calExpiry}
                onChange={(e) => setCalExpiry(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Ghi chú / Số tem kiểm định</label>
              <input
                value={calNote}
                onChange={(e) => setCalNote(e.target.value)}
                placeholder="VD: Tem kiểm định số KD-2026-889"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setCalDevice(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold"
              >
                Hủy
              </button>
              <button
                onClick={() =>
                  calibrateMut.mutate({
                    id: calDevice.id,
                    calibrationDate: calDate,
                    calibrationExpiresAt: calExpiry,
                    note: calNote,
                  })
                }
                className="px-4 py-2 rounded-lg bg-sky-600 text-white font-semibold"
              >
                Lưu & Ghi Audit Log
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Device Detail Modal */}
      {detailDevice && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setDetailDevice(null)}
        >
          <div
            className="bg-white rounded-xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900">{detailDevice.serialNumber}</h3>
                  {detailDevice.isLegalDevice && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                      Thiết bị đo pháp lý
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {detailDevice.name} · {detailDevice.model}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailDevice(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Trạm quan trắc</div>
                <div className="font-bold text-slate-900 mt-0.5">{detailDevice.station?.code}</div>
                <div className="text-[11px] text-slate-600">{detailDevice.station?.name}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Đơn vị & Địa bàn</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {detailDevice.station?.plant?.utility?.name}
                </div>
                <div className="text-[11px] text-slate-600">{detailDevice.station?.area?.name}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Uptime 30 ngày</div>
                <div className="text-base font-bold tabular-nums text-slate-900 mt-0.5">
                  {detailDevice.station?.status === 'NO_DATA'
                    ? 'Chưa truyền'
                    : `${detailDevice.uptimePercent30d}%`}
                </div>
                <div className="text-[11px] text-slate-500">
                  Tín hiệu cuối: {formatDateTime(detailDevice.lastHeartbeatAt)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">
                  Hiệu chuẩn / Kiểm định
                </div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  Từ {formatShortDate(detailDevice.calibrationDate)}
                </div>
                <div className="text-[11px] text-slate-600">
                  Hết hạn: <b>{formatShortDate(detailDevice.calibrationExpiresAt)}</b>
                </div>
              </div>
            </div>

            {detailDevice.lastSignalLossReason && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">
                <span className="font-bold">Lý do mất dữ liệu / bảo trì gần nhất:</span>{' '}
                {detailDevice.lastSignalLossReason}
              </div>
            )}

            <div className="rounded-lg border border-slate-200 p-3">
              <div className="font-bold text-slate-800 mb-1.5">
                Ticket bảo trì đang mở ({detailDevice.maintenanceTickets?.length ?? 0})
              </div>
              {detailDevice.maintenanceTickets?.length > 0 ? (
                <div className="space-y-1.5">
                  {detailDevice.maintenanceTickets.map((t: any) => (
                    <div
                      key={t.id}
                      className="rounded bg-slate-50 px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-slate-800">
                        <b>{t.code}</b> — {t.title}
                      </span>
                      <StatusBadge
                        tone={t.status === 'RESOLVED' ? 'GREEN' : t.status === 'IN_PROGRESS' ? 'INFO' : 'YELLOW'}
                        label={MAINTENANCE_STATUS_LABELS[t.status] || t.status}
                        size="xs"
                        icon="none"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-slate-400">Không có ticket bảo trì đang mở.</div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  const stId = detailDevice.stationId;
                  setDetailDevice(null);
                  navigate(`/stations?stationId=${stId}`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2 font-semibold"
              >
                <MapPin className="w-3.5 h-3.5" /> Mở chi tiết trạm
              </button>

              <div className="flex items-center gap-2">
                {user?.role === 'OPERATOR' && (
                  <button
                    type="button"
                    onClick={() => {
                      const d = detailDevice;
                      setDetailDevice(null);
                      setCalDevice(d);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 text-sky-700 px-3 py-2 font-semibold hover:bg-sky-100"
                  >
                    <Wrench className="w-3.5 h-3.5" /> Gia hạn HC
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailDevice(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

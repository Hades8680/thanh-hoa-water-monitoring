import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  ClipboardList,
  Clock,
  Cpu,
  MessageSquareWarning,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CATEGORY_LABELS,
  ESCALATION_LABELS,
  WORKFLOW_STATUS_LABELS,
  type EscalationLevel,
  type IncidentCategory,
  type IncidentWorkflowStatus,
} from '@water/shared';
import { apiClient, formatDateTime, formatNumber } from '../api/client';
import { QualityTrafficBadge, StatusBadge } from '../components/StatusBadge';
import { ThanhHoaMap } from '../components/ThanhHoaMap';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_SHORT_LABELS,
  formatSlaCountdown,
  getDefaultRoleTaskGuide,
} from '../utils/labels';

export function OverviewPage() {
  const [period, setPeriod] = useState<'24h' | '7d' | '30d' | 'quarter'>('30d');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const navigate = useNavigate();
  const { user, canAccessScreen } = useAuth();
  const showUtilitiesRanking = canAccessScreen('M2');

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-overview', period],
    queryFn: async () => (await apiClient.get('/dashboard/overview', { params: { period } })).data,
  });

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-14 rounded-xl bg-white border border-slate-200" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 rounded-xl bg-white border border-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        Không tải được dữ liệu tổng quan toàn tỉnh. Vui lòng kiểm tra kết nối máy chủ.
      </div>
    );
  }

  const { kpis, mapStations, myAssignedTasks = [], openAlerts, trend30Days, bottom5Utilities } = data;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Page Header & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-xs">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
            {user?.role === 'UTILITY' && user.utilityName
              ? `Tổng quan chất lượng nước sạch — ${user.utilityName}`
              : user?.role === 'AREA_OFFICER' && user.areaName
                ? `Tổng quan chất lượng nước sạch — ${user.areaName}`
                : 'Tổng quan giám sát chất lượng nước sạch Thanh Hóa'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              Cập nhật: <b className="text-slate-700">{formatDateTime(data.updatedAt)}</b>
            </span>
            <span>
              Dữ liệu trạm:{' '}
              <b className="text-slate-700">{formatDateTime(data.latestDataReceivedAt)}</b>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-slate-100 p-1 rounded-lg w-full sm:w-auto shrink-0">
          {(
            [
              { key: '24h', label: '24 giờ' },
              { key: '7d', label: '7 ngày' },
              { key: '30d', label: '30 ngày' },
              { key: 'quarter', label: 'Quý' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              onClick={() => setPeriod(opt.key)}
              className={`px-2 sm:px-3 py-2 sm:py-1.5 rounded-md text-xs font-semibold text-center transition ${
                period === opt.key
                  ? 'bg-white text-sky-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 KPI Cards — 2-column grid on mobile for quick above-the-fold scanning */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-4">
        {/* K1 WQCI */}
        <button
          type="button"
          onClick={() => navigate('/stations')}
          className="text-left rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs hover:border-sky-400 active:scale-[0.99] hover:shadow-md transition flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
              Chỉ số WQCI
            </span>
            <Activity className="w-4 h-4 text-sky-600 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900">
              {kpis.k1.value !== null ? `${kpis.k1.value}%` : 'Không đủ DL'}
            </div>
            <div className="mt-1">
              <QualityTrafficBadge status={kpis.k1.status} />
            </div>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
            {formatNumber(kpis.k1.validRecords)} bản ghi hợp lệ
            {kpis.k1.excludedRecords > 0 && (
              <span className="text-amber-700"> · loại {kpis.k1.excludedRecords} QA/QC</span>
            )}
          </div>
        </button>

        {/* K2 Population */}
        <button
          type="button"
          onClick={() => navigate('/stations')}
          className="text-left rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs hover:border-sky-400 active:scale-[0.99] hover:shadow-md transition flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
              Dân số đạt chuẩn
            </span>
            <Users className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900">
              {kpis.k2.value !== null ? `${kpis.k2.value}%` : 'Không đủ DL'}
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              <StatusBadge tone="INFO" label="Ước tính" size="xs" icon="none" />
            </div>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 tabular-nums leading-snug">
            {formatNumber(kpis.k2.greenPopulation)} / {formatNumber(kpis.k2.totalPopulation)} dân
          </div>
        </button>

        {/* K3 Open Breaches */}
        <button
          type="button"
          onClick={() => navigate('/incidents')}
          className="text-left rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs hover:border-rose-400 active:scale-[0.99] hover:shadow-md transition flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
              Vượt ngưỡng mở
            </span>
            <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900">{kpis.k3.value}</div>
            <div className="mt-1">
              <StatusBadge
                tone={kpis.k3.value === 0 ? 'GREEN' : 'RED'}
                label={kpis.k3.value === 0 ? 'Không có sự cố' : `${kpis.k3.redCount} Đỏ · ${kpis.k3.yellowCount} Vàng`}
                size="xs"
              />
            </div>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
            Tổng {kpis.k3.totalOpenAlerts} sự kiện đang theo dõi
          </div>
        </button>

        {/* K5 Station Uptime */}
        <button
          type="button"
          onClick={() => navigate(canAccessScreen('M4') ? '/devices' : '/stations')}
          className="text-left rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs hover:border-sky-400 active:scale-[0.99] hover:shadow-md transition flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
              Hoạt động trạm
            </span>
            <Cpu className="w-4 h-4 text-sky-600 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900">
              {kpis.k5.value !== null ? `${kpis.k5.value}%` : 'Không đủ DL'}
            </div>
            <div className="mt-1">
              <StatusBadge
                tone={kpis.k5.status}
                label={kpis.k5.status === 'GREEN' ? 'Đạt ≥95%' : 'Cần kiểm tra'}
                size="xs"
              />
            </div>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
            {kpis.k5.onlineStations}/{kpis.k5.totalStations} online · {kpis.k5.signalLossStations} mất tín hiệu
          </div>
        </button>

        {/* Violating Utilities */}
        <button
          type="button"
          onClick={() => navigate(canAccessScreen('M2') ? '/utilities' : '/incidents')}
          className="text-left rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs hover:border-rose-400 active:scale-[0.99] hover:shadow-md transition flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
              Đơn vị vi phạm
            </span>
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900">
              {kpis.violatingUtilities.value}
              <span className="text-xs sm:text-sm font-normal text-slate-400">
                /{kpis.violatingUtilities.totalUtilities}
              </span>
            </div>
            <div className="mt-1">
              <StatusBadge
                tone={kpis.violatingUtilities.value === 0 ? 'GREEN' : 'RED'}
                label={kpis.violatingUtilities.value === 0 ? 'Tuân thủ đủ' : 'Cần xử lý'}
                size="xs"
              />
            </div>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
            Vượt ngưỡng, trễ nghĩa vụ hoặc lệch dữ liệu
          </div>
        </button>

        {/* K9 Citizen Complaints */}
        <button
          type="button"
          onClick={() => navigate('/incidents?tab=complaints')}
          className="text-left rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs hover:border-amber-400 active:scale-[0.99] hover:shadow-md transition flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-500 leading-tight">
              Phản ánh dân
            </span>
            <MessageSquareWarning className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-slate-900">{kpis.k9.total}</div>
            <div className="mt-1">
              <StatusBadge
                tone={kpis.k9.newCount > 0 ? 'YELLOW' : 'GREEN'}
                label={`${kpis.k9.newCount} mới · ${kpis.k9.inProgressCount} đang xử lý`}
                size="xs"
              />
            </div>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
            Đã xử lý: {kpis.k9.resolvedCount} (Hotline, Zalo, 1022)
          </div>
        </button>
      </div>

      {/* Highlighted Assigned Tasks for Current User / Unit */}
      {myAssignedTasks.length > 0 && (
        <div className="rounded-xl border border-sky-300 bg-gradient-to-br from-sky-50 via-white to-white shadow-xs overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-3 bg-sky-600 text-white">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardList className="w-4 h-4 shrink-0" />
              <h2 className="text-xs sm:text-sm font-bold truncate">
                Nhiệm vụ đang giao cho đơn vị bạn ({myAssignedTasks.length} việc cần xử lý)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/incidents?assignedOnly=true')}
              className="text-xs font-semibold text-sky-100 hover:text-white inline-flex items-center gap-1 shrink-0"
            >
              Mở danh sách việc của tôi <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-sky-100">
            {myAssignedTasks.slice(0, 4).map((task: any) => {
              const sla = formatSlaCountdown(task.slaDeadlineAt);
              const directive =
                task.latestAssignment?.directiveNote ||
                getDefaultRoleTaskGuide(task.assignedToRole, task.category);
              return (
                <div
                  key={task.id}
                  className="px-3.5 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-sky-50/40 transition"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <StatusBadge
                        tone={task.severity === 'RED' ? 'RED' : 'YELLOW'}
                        label={task.severity === 'RED' ? 'Mức Đỏ' : 'Mức Vàng'}
                        size="xs"
                      />
                      <span className="text-xs font-bold text-slate-900">{task.code}</span>
                      <StatusBadge
                        tone="INFO"
                        label={WORKFLOW_STATUS_LABELS[task.workflowStatus as IncidentWorkflowStatus]}
                        size="xs"
                        icon="none"
                      />
                      {sla && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            sla.isOverdue
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <Clock className="w-3 h-3" /> {sla.text}
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-semibold text-slate-800 line-clamp-1">
                      {task.triggerSummary}
                    </div>

                    <div className="rounded-lg bg-sky-50/80 border border-sky-200/70 px-2.5 py-1.5 text-[11px] text-sky-950">
                      <span className="font-bold text-sky-800">Nhiệm vụ:</span> {directive}
                      {task.latestAssignment && (
                        <span className="block sm:inline sm:ml-2 text-[10px] text-slate-500 tabular-nums">
                          (Giao bởi <b>{task.latestAssignment.assignedByName}</b> lúc{' '}
                          {formatDateTime(task.latestAssignment.assignedAt)})
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/incidents?id=${task.id}`)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2 text-xs font-semibold shrink-0 shadow-xs transition"
                  >
                    Xử lý ngay <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Row 2: Issues First (Open Alerts) + Map Overview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-6">
        {/* Open Alerts Panel */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white shadow-xs flex flex-col">
          <div className="flex items-center justify-between gap-2 px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Cảnh báo & sự cố đang mở ({openAlerts.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Hiển thị vấn đề nghiêm trọng trước · bấm để mở hồ sơ xử lý sự cố
              </p>
            </div>
            <button
              onClick={() => navigate('/incidents')}
              className="text-xs font-semibold text-sky-600 hover:text-sky-700 inline-flex items-center gap-1 shrink-0"
            >
              Xem tất cả <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {openAlerts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Không có cảnh báo đang mở trong phạm vi được phân quyền.
              </div>
            ) : (
              (showAllAlerts ? openAlerts : openAlerts.slice(0, 4)).map((inc: any) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => navigate(`/incidents?id=${inc.id}`)}
                  className="w-full text-left px-3.5 sm:px-5 py-3 sm:py-3.5 hover:bg-slate-50 active:bg-slate-100 transition block"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusBadge
                        tone={inc.severity === 'RED' ? 'RED' : 'YELLOW'}
                        label={inc.severity === 'RED' ? 'Mức Đỏ' : 'Mức Vàng'}
                        size="xs"
                      />
                      <span className="text-xs font-bold text-slate-900">{inc.code}</span>
                      <StatusBadge
                        tone="NEUTRAL"
                        label={WORKFLOW_STATUS_LABELS[inc.workflowStatus as IncidentWorkflowStatus]}
                        size="xs"
                        icon="none"
                      />
                    </div>
                    <span
                      className="text-[11px] text-slate-500 tabular-nums shrink-0"
                      title={`Phát sinh: ${formatDateTime(inc.createdAt)} · Cập nhật: ${formatDateTime(inc.updatedAt || inc.createdAt)}`}
                    >
                      {inc.updatedAt &&
                      new Date(inc.updatedAt).getTime() - new Date(inc.createdAt).getTime() > 60_000
                        ? `Cập nhật: ${formatDateTime(inc.updatedAt)}`
                        : formatDateTime(inc.createdAt)}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-800 line-clamp-2">
                    {inc.triggerSummary}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {inc.utility?.name} · {inc.area?.name}
                    </span>
                    <span className="text-[10px] font-medium text-amber-700">
                      {inc.escalationLevel !== 'NONE'
                        ? ESCALATION_LABELS[inc.escalationLevel as EscalationLevel]
                        : CATEGORY_LABELS[inc.category as IncidentCategory]}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500">
                    <div>
                      Phụ trách:{' '}
                      <b className={inc.isAssignedToMe ? 'text-sky-700' : 'text-slate-700'}>
                        {inc.assignedToUser?.fullName ||
                          (inc.assignedToRole ? ROLE_SHORT_LABELS[inc.assignedToRole] : 'Chưa phân công')}
                      </b>
                      {inc.assignedToUser && inc.assignedToRole && (
                        <span className="text-slate-400">
                          {' '}
                          ({ROLE_SHORT_LABELS[inc.assignedToRole] || inc.assignedToRole})
                        </span>
                      )}
                    </div>
                    {inc.isAssignedToMe && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                        Giao cho bạn
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
          {openAlerts.length > 4 && (
            <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-center rounded-b-xl">
              <button
                type="button"
                onClick={() => setShowAllAlerts((prev) => !prev)}
                className="text-xs font-semibold text-sky-700 hover:text-sky-800"
              >
                {showAllAlerts
                  ? 'Thu gọn danh sách'
                  : `Xem thêm ${openAlerts.length - 4} cảnh báo khác`}
              </button>
            </div>
          )}
        </div>

        {/* Province Map Overview */}
        <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white shadow-xs p-3.5 sm:p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900">
                {user?.role === 'UTILITY'
                  ? 'Bản đồ trạng thái trạm quan trắc thuộc đơn vị'
                  : user?.role === 'AREA_OFFICER'
                    ? `Bản đồ trạng thái trạm quan trắc — ${user.areaName || 'địa bàn phụ trách'}`
                    : 'Bản đồ trạng thái trạm quan trắc tỉnh Thanh Hóa'}
              </h2>
              <p className="text-[11px] text-slate-500">
                Chạm vào điểm trạm để xem biểu đồ chi tiết & kiểm soát QA/QC
              </p>
            </div>
            <button
              onClick={() => navigate('/stations')}
              className="text-xs font-semibold text-sky-600 hover:text-sky-700 inline-flex items-center gap-1 shrink-0"
            >
              Chi tiết <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <ThanhHoaMap
            stations={mapStations}
            heightClass="h-[260px] sm:h-[340px]"
            onSelectStation={(stationId) => navigate(`/stations?stationId=${stationId}`)}
          />
        </div>
      </div>

      {/* Row 3: 30-day WQCI Trend (+ Bottom 5 Utilities for province-level roles with M2 access) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-6">
        {/* 30-day WQCI Trend */}
        <div
          className={`${showUtilitiesRanking ? 'xl:col-span-7' : 'xl:col-span-12'} rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs`}
        >
          <div className="flex items-center justify-between mb-3 sm:mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Xu hướng chỉ số tuân thủ chất lượng nước (WQCI) 30 ngày
              </h2>
              <p className="text-[11px] text-slate-500">
                Chỉ tính bản ghi QA/QC hợp lệ · Đường ngưỡng: Xanh ≥ 98%, Vàng ≥ 95%
              </p>
            </div>
          </div>

          <div className="h-[220px] sm:h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend30Days} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="wqciGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0284c7" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis domain={[85, 100]} tick={{ fontSize: 11, fill: '#64748b' }} unit="%" />
                <Tooltip
                  formatter={(v: any) => [`${v}%`, 'WQCI']}
                  labelFormatter={(l) => `Ngày ${l}`}
                />
                <ReferenceLine
                  y={98}
                  stroke="#10b981"
                  strokeDasharray="4 4"
                  label={{ value: '98% (Xanh)', position: 'insideTopRight', fill: '#059669', fontSize: 11 }}
                />
                <ReferenceLine
                  y={95}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  label={{ value: '95% (Vàng)', position: 'insideBottomRight', fill: '#d97706', fontSize: 11 }}
                />
                <Area
                  type="monotone"
                  dataKey="wqci"
                  stroke="#0284c7"
                  strokeWidth={2.2}
                  fill="url(#wqciGrad)"
                  connectNulls
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Bottom 5 Worst Utilities (only shown for roles with Ranking permission) */}
        {showUtilitiesRanking && (
          <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white shadow-xs flex flex-col">
            <div className="flex items-center justify-between gap-2 px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900">5 đơn vị cần chú ý nhất</h2>
                <p className="text-[11px] text-slate-500">
                  Xếp từ điểm thấp nhất (50% WQCI + 20% MTTR + 20% Nghĩa vụ + 10% Đối chiếu)
                </p>
              </div>
              <button
                onClick={() => navigate('/utilities')}
                className="text-xs font-semibold text-sky-600 hover:text-sky-700 inline-flex items-center gap-1 shrink-0"
              >
                Xếp hạng <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 flex-1">
              {bottom5Utilities.map((u: any) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => navigate(`/utilities?selected=${u.id}`)}
                  className="w-full text-left px-3.5 sm:px-5 py-3 hover:bg-slate-50 active:bg-slate-100 transition flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{u.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {u.areaName} · WQCI:{' '}
                      <b className="tabular-nums">
                        {u.wqci !== null ? `${u.wqci}%` : 'Không đủ DL'}
                      </b>{' '}
                      · Sự cố mở: <b>{u.openIncidentsCount}</b> · Nghĩa vụ: <b>{u.k7Percent}%</b>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold tabular-nums text-slate-900">
                      {u.score}
                      <span className="text-[11px] font-normal text-slate-400">/100</span>
                    </div>
                    <QualityTrafficBadge status={u.wqciStatus} />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

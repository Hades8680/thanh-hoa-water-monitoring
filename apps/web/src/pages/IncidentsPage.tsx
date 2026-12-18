import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  MessageSquareWarning,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Undo2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  ESCALATION_LABELS,
  WORKFLOW_STATUS_LABELS,
  type EscalationLevel,
  type IncidentCategory,
  type IncidentWorkflowStatus,
} from '@water/shared';
import { apiClient, formatDateTime, formatShortDate } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_SHORT_LABELS,
  SAMPLE_TYPE_LABELS,
  formatSlaCountdown,
  getDefaultRoleTaskGuide,
  getNowLocalInput,
  getParameterLabel,
} from '../utils/labels';

const WORKFLOW_STEPS: Array<{ key: IncidentWorkflowStatus; shortLabel: string }> = [
  { key: 'NEW' as IncidentWorkflowStatus, shortLabel: '1. Mới' },
  { key: 'ACKNOWLEDGED' as IncidentWorkflowStatus, shortLabel: '2. Tiếp nhận' },
  { key: 'IN_PROGRESS' as IncidentWorkflowStatus, shortLabel: '3. Đang xử lý' },
  { key: 'PENDING_VERIFICATION' as IncidentWorkflowStatus, shortLabel: '4. Chờ xác minh' },
  { key: 'CLOSED' as IncidentWorkflowStatus, shortLabel: '5. Đã đóng' },
];

const TRIGGER_SOURCE_LABELS: Record<string, string> = {
  IOT_15M: 'Trạm IoT online (vượt ngưỡng liên tục ≥15 phút)',
  LAB_SAMPLE: 'Kết quả xét nghiệm phòng Lab',
  DEVICE_MONITOR: 'Giám sát thiết bị / mất tín hiệu',
  K8_CHECK: 'Đối chiếu độ lệch dữ liệu',
};

const NOTIF_CHANNEL_LABELS: Record<string, string> = {
  ZALO_OA: 'Zalo OA',
  SMS: 'SMS',
  EMAIL: 'Email',
};

function formatTimelineAction(raw: string): string {
  return raw.replace(
    /\b(CUSTOMER|WATER_AUTHORITY|HEALTH_AUTHORITY|OPERATOR|UTILITY|AREA_OFFICER)\b/g,
    (m) => ROLE_SHORT_LABELS[m] || m,
  );
}

function renderNotificationContent(message: string) {
  const levelMatch = message.match(
    /^\[(ĐỎ[^\]]*|VÀNG[^\]]*|ĐÃ ĐÓNG[^\]]*|GIAO VIỆC[^\]]*|THU HỒI GIAO VIỆC[^\]]*)\]\s*(.*)$/,
  );
  const levelTag = levelMatch ? levelMatch[1] : null;
  const body = levelMatch ? levelMatch[2] : message;

  const isRed = levelTag?.startsWith('ĐỎ');
  const isClosed = levelTag?.startsWith('ĐÃ ĐÓNG');
  const isAssign = levelTag?.startsWith('GIAO VIỆC');
  const isUndoAssign = levelTag?.startsWith('THU HỒI GIAO VIỆC');

  // Detect semicolon-separated parameter breach list like "SC-2026-007: pH: 9.9 (ngưỡng ...); Độ đục: 3 NTU..."
  const colonIdx = body.indexOf(': ');
  const prefix = colonIdx > 0 ? body.slice(0, colonIdx) : null;
  const rest = colonIdx > 0 ? body.slice(colonIdx + 2) : body;
  const parts = rest.includes('; ') && rest.includes('ngưỡng') ? rest.split('; ') : null;

  return (
    <div className="mt-1 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
        {levelTag && (
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
              isRed
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : isClosed
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : isAssign
                    ? 'bg-sky-50 border-sky-200 text-sky-700'
                    : isUndoAssign
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {levelTag}
          </span>
        )}
        {parts ? (
          <span className="font-semibold text-slate-800">
            {prefix} — {parts.length} chỉ tiêu vượt ngưỡng:
          </span>
        ) : (
          <span>{body}</span>
        )}
      </div>

      {parts && (
        <div className="flex flex-wrap gap-1">
          {parts.map((item, idx) => (
            <span
              key={idx}
              className="px-2 py-0.5 rounded border border-rose-300 bg-rose-50 text-rose-800 text-[11px] font-semibold tabular-nums"
            >
              {item.replace(/\.$/, '')}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const COMPLAINT_CHANNEL_LABELS: Record<string, string> = {
  HOTLINE: 'Đường dây nóng',
  ZALO_OA: 'Zalo OA',
  PORTAL_1022: 'Tổng đài 1022',
};

export function IncidentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'incidents' | 'complaints'>(
    searchParams.get('tab') === 'complaints' ? 'complaints' : 'incidents',
  );
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('id'));
  const [severityFilter, setSeverityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [assignedRoleFilter, setAssignedRoleFilter] = useState('');
  const [assignedOnly, setAssignedOnly] = useState(searchParams.get('assignedOnly') === 'true');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllIncidents, setShowAllIncidents] = useState(false);
  const [showAllTimeline, setShowAllTimeline] = useState(false);
  const [showAllNotifications, setShowAllNotifications] = useState(false);

  // Action form states
  const [assignRole, setAssignRole] = useState('UTILITY');
  const [assignNote, setAssignNote] = useState('');
  const [showUndoAssign, setShowUndoAssign] = useState(false);
  const [undoReason, setUndoReason] = useState('');
  const [explanation, setExplanation] = useState('');
  const [correctiveAction, setCorrectiveAction] = useState('');
  const [verificationEvidence, setVerificationEvidence] = useState('');
  const [closeBasis, setCloseBasis] = useState('');
  const [closeBasisError, setCloseBasisError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Complaint modal
  const [showComplaintModal, setShowComplaintModal] = useState(false);
  const [complaintForm, setComplaintForm] = useState({
    channel: 'HOTLINE',
    areaId: '',
    utilityId: '',
    reporterName: '',
    reporterPhone: '',
    address: '',
    content: '',
    receivedAt: getNowLocalInput(),
  });

  const { user } = useAuth();
  const listRef = useRef<HTMLDivElement | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const handleSelectIncident = (id: string) => {
    setSelectedId(id);
    setSearchParams({ id });
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
  };

  const { data: listData, isLoading } = useQuery({
    queryKey: ['incidents-list', severityFilter, statusFilter, assignedRoleFilter, assignedOnly, searchQuery],
    queryFn: async () =>
      (
        await apiClient.get('/incidents', {
          params: {
            severity: severityFilter || undefined,
            workflowStatus: statusFilter || undefined,
            assignedRole: assignedRoleFilter || undefined,
            assignedOnly: assignedOnly ? 'true' : undefined,
            search: searchQuery.trim() || undefined,
          },
        })
      ).data,
  });

  useEffect(() => {
    const qId = searchParams.get('id');
    if (qId) setSelectedId(qId);
    else if (!selectedId && listData?.items?.length > 0) {
      setSelectedId(listData.items[0].id);
    }
  }, [searchParams, listData, selectedId]);

  const { data: detail } = useQuery({
    queryKey: ['incident-detail', selectedId],
    enabled: Boolean(selectedId) && activeTab === 'incidents',
    queryFn: async () => (await apiClient.get(`/incidents/${selectedId}`)).data,
  });

  useEffect(() => {
    if (detail) {
      setExplanation(detail.explanation || '');
      setCorrectiveAction(detail.correctiveAction || '');
      setVerificationEvidence(detail.verificationEvidence || '');
      setCloseBasis('');
      setCloseBasisError(null);
      setActionMessage(null);
      setActionError(null);
      setShowUndoAssign(false);
      setUndoReason('');
    }
  }, [detail?.id]);

  const { data: complaints } = useQuery({
    queryKey: ['citizen-complaints'],
    queryFn: async () => (await apiClient.get('/incidents/complaints/list')).data,
  });

  const { data: catalog } = useQuery({
    queryKey: ['incidents-catalog'],
    queryFn: async () => (await apiClient.get('/incidents/meta/catalog')).data,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['incidents-list'] });
    queryClient.invalidateQueries({ queryKey: ['incident-detail', selectedId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
  };

  const assignMut = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post(`/incidents/${selectedId}/assign`, {
          assignedToRole: assignRole,
          note: assignNote,
        })
      ).data,
    onSuccess: () => {
      setAssignNote('');
      setShowUndoAssign(false);
      setActionError(null);
      setActionMessage('Đã giao việc xử lý và ghi nhật ký sự cố.');
      refreshAll();
    },
    onError: (err: any) => setActionError(err.response?.data?.message || 'Lỗi khi giao việc'),
  });

  const undoAssignMut = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post(`/incidents/${selectedId}/undo-assign`, {
          reason: undoReason,
        })
      ).data,
    onSuccess: (res: any) => {
      setUndoReason('');
      setShowUndoAssign(false);
      setActionError(null);
      setActionMessage(
        `Đã hoàn tác giao việc: thu hồi từ ${res.recalledName} → ${res.restoredName} và ghi nhật ký kiểm toán.`,
      );
      refreshAll();
    },
    onError: (err: any) =>
      setActionError(err.response?.data?.message || 'Không thể hoàn tác giao việc'),
  });

  const progressMut = useMutation({
    mutationFn: async (nextStatus: IncidentWorkflowStatus) =>
      (
        await apiClient.post(`/incidents/${selectedId}/progress`, {
          workflowStatus: nextStatus,
          explanation,
          correctiveAction,
          verificationEvidence,
        })
      ).data,
    onSuccess: () => {
      setActionError(null);
      setActionMessage('Đã cập nhật giải trình & trạng thái xử lý.');
      refreshAll();
    },
    onError: (err: any) => setActionError(err.response?.data?.message || 'Lỗi cập nhật tiến độ'),
  });

  const verifyCloseMut = useMutation({
    mutationFn: async (approved: boolean) =>
      (
        await apiClient.post(`/incidents/${selectedId}/verify-close`, {
          approved,
          closeBasis,
          verificationEvidence,
        })
      ).data,
    onSuccess: (res: any) => {
      setActionError(null);
      if (res.followUpSchedulesCreated > 0) {
        setActionMessage(
          `Đã xác minh và ĐÓNG sự cố. Hệ thống tự động sinh ${res.followUpSchedulesCreated} lịch lấy mẫu hậu kiểm (1 lần/tháng × 3 tháng).`,
        );
      } else {
        setActionMessage('Đã hoàn tất xác minh sự cố và ghi Audit Log.');
      }
      refreshAll();
    },
    onError: (err: any) => setActionError(err.response?.data?.message || 'Không thể đóng sự cố'),
  });

  const createComplaintMut = useMutation({
    mutationFn: async (payload: typeof complaintForm) =>
      (
        await apiClient.post('/incidents/complaints', {
          ...payload,
          areaId: payload.areaId || user?.areaId || '',
          receivedAt: payload.receivedAt ? new Date(payload.receivedAt).toISOString() : undefined,
        })
      ).data,
    onSuccess: () => {
      setShowComplaintModal(false);
      setComplaintForm({
        channel: 'HOTLINE',
        areaId: '',
        utilityId: '',
        reporterName: '',
        reporterPhone: '',
        address: '',
        content: '',
        receivedAt: getNowLocalInput(),
      });
      queryClient.invalidateQueries({ queryKey: ['citizen-complaints'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const updateComplaintMut = useMutation({
    mutationFn: async (vars: { id: string; status: string; resolutionNote?: string }) =>
      (
        await apiClient.patch(`/incidents/complaints/${vars.id}`, {
          status: vars.status,
          resolutionNote: vars.resolutionNote,
        })
      ).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['citizen-complaints'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const canCloseCurrentIncident =
    detail &&
    detail.workflowStatus !== 'CLOSED' &&
    ((detail.category === 'MICROBIOLOGY' && user?.roleMeta.canCloseMicrobioIncident) ||
      (detail.category !== 'MICROBIOLOGY' && user?.roleMeta.canClosePhysicoIncident));

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-xs">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Quản lý sự cố, cảnh báo & Phản ánh người dân
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Quy trình 5 bước (Mới → Tiếp nhận → Đang xử lý → Chờ xác minh → Đóng) · Leo thang 1h /
            4h / 24h · Hậu kiểm tự động
          </p>
        </div>

        <div className="grid grid-cols-2 md:flex items-center gap-1 bg-slate-100 p-1 rounded-lg w-full md:w-auto shrink-0">
          <button
            onClick={() => setActiveTab('incidents')}
            className={`px-3 py-2 md:py-1.5 rounded-md text-xs font-bold text-center transition ${
              activeTab === 'incidents' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Hồ sơ sự cố ({listData?.counts?.total ?? 0})
          </button>
          <button
            onClick={() => setActiveTab('complaints')}
            className={`px-3 py-2 md:py-1.5 rounded-md text-xs font-bold text-center transition ${
              activeTab === 'complaints' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Phản ánh ({complaints?.length ?? 0})
          </button>
        </div>
      </div>

      {/* TAB 1: INCIDENTS */}
      {activeTab === 'incidents' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5">
          {/* Left: Incident List */}
          <div ref={listRef} className="scroll-mt-16 xl:col-span-5 space-y-3">
            {/* Quick Task Filter Chips: All vs Assigned to My Unit */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAssignedOnly(false)}
                className={`rounded-xl border px-3 py-2 font-bold transition flex items-center justify-between gap-1 ${
                  !assignedOnly
                    ? 'border-sky-500 bg-sky-50 text-sky-800 shadow-xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="truncate">Tất cả sự cố</span>
                <span className="px-1.5 py-0.5 rounded-full bg-white/80 text-[11px] tabular-nums">
                  {listData?.counts?.total ?? 0}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAssignedOnly(true);
                  setAssignedRoleFilter('');
                }}
                className={`rounded-xl border px-3 py-2 font-bold transition flex items-center justify-between gap-1 ${
                  assignedOnly
                    ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                    : 'border-sky-200 bg-sky-50/50 text-sky-800 hover:bg-sky-50'
                }`}
              >
                <span className="inline-flex items-center gap-1 truncate">
                  <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                  Giao cho bạn
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                    assignedOnly ? 'bg-white/20 text-white' : 'bg-sky-600 text-white'
                  }`}
                >
                  {listData?.counts?.assignedToMe ?? 0}
                </span>
              </button>
            </div>

            <div className="space-y-2 bg-white p-3 rounded-xl border border-slate-200 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tìm theo mã sự cố, đơn vị cấp nước, nội dung..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 sm:py-1.5 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 sm:py-1.5 bg-white"
                >
                  <option value="">Tất cả mức độ</option>
                  <option value="RED">Mức Đỏ (Nghiêm trọng)</option>
                  <option value="YELLOW">Mức Vàng (Cảnh báo)</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 sm:py-1.5 bg-white"
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(WORKFLOW_STATUS_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              {!assignedOnly && (
                <select
                  value={assignedRoleFilter}
                  onChange={(e) => setAssignedRoleFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 sm:py-1.5 bg-white"
                >
                  <option value="">Lọc theo đơn vị được giao: Tất cả</option>
                  <option value="UTILITY">Đơn vị cấp nước</option>
                  <option value="OPERATOR">Đơn vị vận hành</option>
                  <option value="HEALTH_AUTHORITY">Cơ quan Y tế (CDC)</option>
                  <option value="WATER_AUTHORITY">CQ Quản lý cấp nước (Sở XD)</option>
                  <option value="UNASSIGNED">Chưa phân công</option>
                </select>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100 overflow-hidden">
              {isLoading ? (
                <div className="p-8 text-center text-xs text-slate-400">Đang tải danh sách sự cố...</div>
              ) : (listData?.items ?? []).length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">Không có sự cố phù hợp.</div>
              ) : (
                (showAllIncidents
                  ? (listData?.items ?? [])
                  : (listData?.items ?? []).slice(0, 8)
                ).map((inc: any) => (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => handleSelectIncident(inc.id)}
                    className={`w-full text-left p-3.5 sm:p-4 hover:bg-sky-50/50 active:bg-sky-100/60 transition block ${
                      selectedId === inc.id ? 'bg-sky-50/80 border-l-4 border-l-sky-600' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <StatusBadge
                          tone={inc.severity === 'RED' ? 'RED' : 'YELLOW'}
                          label={inc.severity === 'RED' ? 'Đỏ' : 'Vàng'}
                          size="xs"
                        />
                        <span className="text-xs font-bold text-slate-900">{inc.code}</span>
                        <StatusBadge
                          tone={inc.workflowStatus === 'CLOSED' ? 'GREEN' : 'NEUTRAL'}
                          label={WORKFLOW_STATUS_LABELS[inc.workflowStatus as IncidentWorkflowStatus]}
                          size="xs"
                          icon="none"
                        />
                      </div>
                      <span
                        className="text-[10px] text-slate-500 tabular-nums shrink-0"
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
                    <div className="mt-1.5 text-[11px] text-slate-500 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {inc.utility?.name} · {inc.area?.name}
                      </span>
                      {inc.escalationLevel !== 'NONE' && inc.workflowStatus !== 'CLOSED' && (
                        <span className="text-[10px] font-bold text-rose-600 shrink-0">
                          {ESCALATION_LABELS[inc.escalationLevel as EscalationLevel]}
                        </span>
                      )}
                    </div>

                    {/* Clear Assignee & Directive Badge on List Card */}
                    <div className="mt-2 pt-1.5 border-t border-slate-100 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            inc.isAssignedToMe
                              ? 'bg-sky-600 text-white'
                              : inc.assignedToRole
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          <UserCheck className="w-3 h-3 shrink-0" />
                          {inc.isAssignedToMe ? 'Giao cho bạn: ' : 'Phụ trách: '}
                          {inc.assignedToUser?.fullName ||
                            (inc.assignedToRole
                              ? ROLE_SHORT_LABELS[inc.assignedToRole]
                              : 'Chưa giao việc')}
                        </span>
                        {inc.assignedToUser && inc.assignedToRole && (
                          <span className="text-[10px] text-slate-400">
                            {ROLE_SHORT_LABELS[inc.assignedToRole] || inc.assignedToRole}
                          </span>
                        )}
                      </div>
                      {inc.latestAssignment?.directiveNote && (
                        <div className="text-[11px] text-sky-900 bg-sky-50/70 rounded px-2 py-1 line-clamp-1">
                          <b>Chỉ đạo:</b> {inc.latestAssignment.directiveNote}
                        </div>
                      )}
                    </div>
                  </button>
                ))
              )}
              {(listData?.items ?? []).length > 8 && (
                <div className="bg-slate-50/70 px-4 py-2.5 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllIncidents((prev) => !prev)}
                    className="text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    {showAllIncidents
                      ? 'Thu gọn danh sách'
                      : `Xem thêm ${(listData?.items ?? []).length - 8} sự cố khác`}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right: Incident Detail & Workflow Controls */}
          <div ref={detailRef} className="scroll-mt-16 xl:col-span-7">
            {!detail ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center text-xs text-slate-500">
                Chọn một hồ sơ sự cố ở danh sách để xem chi tiết & thao tác xử lý.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs space-y-4 sm:space-y-5">
                {/* Mobile quick back-to-list button */}
                <button
                  type="button"
                  onClick={() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="xl:hidden inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:text-sky-700"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Quay lại danh sách sự cố
                </button>

                {/* Incident Header */}
                <div className="border-b border-slate-100 pb-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-bold text-slate-900">{detail.code}</span>
                      <StatusBadge
                        tone={detail.severity === 'RED' ? 'RED' : 'YELLOW'}
                        label={detail.severity === 'RED' ? 'Mức Đỏ' : 'Mức Vàng'}
                      />
                      <StatusBadge
                        tone={detail.workflowStatus === 'CLOSED' ? 'GREEN' : 'INFO'}
                        label={WORKFLOW_STATUS_LABELS[detail.workflowStatus as IncidentWorkflowStatus]}
                      />
                    </div>
                    {detail.slaDeadlineAt && detail.workflowStatus !== 'CLOSED' && (() => {
                      const sla = formatSlaCountdown(detail.slaDeadlineAt);
                      return (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            sla?.isOverdue
                              ? 'bg-rose-100 border-rose-300 text-rose-800'
                              : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          {sla ? `${sla.text} · ` : ''}Hạn: {formatDateTime(detail.slaDeadlineAt)}
                        </span>
                      );
                    })()}
                  </div>

                  {/* 5-step Visual Workflow Stepper — horizontally scrollable on narrow phones */}
                  <div className="flex sm:grid sm:grid-cols-5 gap-1.5 pt-1 pb-0.5 overflow-x-auto no-scrollbar">
                    {WORKFLOW_STEPS.map((st, idx) => {
                      const currentIdx = WORKFLOW_STEPS.findIndex(
                        (s) => s.key === detail.workflowStatus,
                      );
                      const isDone = idx < currentIdx || detail.workflowStatus === 'CLOSED';
                      const isCurrent = idx === currentIdx && detail.workflowStatus !== 'CLOSED';
                      return (
                        <div
                          key={st.key}
                          className={`rounded-lg px-2.5 sm:px-2 py-1.5 text-center text-[11px] font-semibold border transition whitespace-nowrap shrink-0 ${
                            isDone
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : isCurrent
                                ? 'bg-sky-600 border-sky-600 text-white shadow-xs'
                                : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          {st.shortLabel}
                        </div>
                      );
                    })}
                  </div>

                  {/* Prominent Assigned Task Brief Card */}
                  <div
                    className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                      detail.isAssignedToMe
                        ? 'border-sky-300 bg-sky-50/80'
                        : detail.assignedToRole
                          ? 'border-indigo-200 bg-indigo-50/40'
                          : 'border-amber-200 bg-amber-50/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <ClipboardList
                          className={`w-4 h-4 shrink-0 ${
                            detail.isAssignedToMe ? 'text-sky-600' : 'text-indigo-600'
                          }`}
                        />
                        <span>Nhiệm vụ đang được giao xử lý</span>
                        {detail.isAssignedToMe && (
                          <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white text-[10px] font-bold">
                            Đơn vị bạn phụ trách
                          </span>
                        )}
                      </div>
                      {detail.latestAssignment && (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          Giao lúc <b>{formatDateTime(detail.latestAssignment.assignedAt)}</b>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="rounded-lg bg-white/90 border border-slate-200/80 px-3 py-2">
                        <div className="text-[10px] font-semibold uppercase text-slate-400">
                          Đơn vị / Cá nhân nhận việc
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5">
                          {detail.assignedToUser?.fullName ||
                            (detail.assignedToRole
                              ? ROLE_SHORT_LABELS[detail.assignedToRole]
                              : 'Chưa phân công đơn vị xử lý')}
                        </div>
                        {detail.assignedToRole && (
                          <div className="text-[11px] text-sky-700 font-medium">
                            {ROLE_SHORT_LABELS[detail.assignedToRole] || detail.assignedToRole}
                          </div>
                        )}
                      </div>

                      <div className="rounded-lg bg-white/90 border border-slate-200/80 px-3 py-2">
                        <div className="text-[10px] font-semibold uppercase text-slate-400">
                          Người giao / Chỉ đạo gần nhất
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5">
                          {detail.latestAssignment?.assignedByName || 'Phân công tự động theo quy trình'}
                        </div>
                        {detail.latestAssignment?.assignedByRole && (
                          <div className="text-[11px] text-slate-500">
                            {ROLE_SHORT_LABELS[detail.latestAssignment.assignedByRole] ||
                              detail.latestAssignment.assignedByRole}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg bg-white border border-sky-200/70 px-3 py-2 text-slate-800 leading-relaxed">
                      <span className="font-bold text-sky-900">
                        {detail.latestAssignment?.directiveNote
                          ? 'Yêu cầu chỉ đạo cụ thể: '
                          : 'Nhiệm vụ cần thực hiện: '}
                      </span>
                      {detail.latestAssignment?.directiveNote ||
                        getDefaultRoleTaskGuide(detail.assignedToRole, detail.category)}
                    </div>
                  </div>

                  <div className="text-xs font-semibold text-slate-700 flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span>
                      {CATEGORY_LABELS[detail.category as IncidentCategory]} · {detail.utility?.name} ·{' '}
                      {detail.area?.name}
                    </span>
                    <span className="text-[11px] font-medium text-slate-600">
                      Phụ trách:{' '}
                      <b className="text-slate-900">
                        {detail.assignedToUser?.fullName ||
                          (detail.assignedToRole
                            ? ROLE_SHORT_LABELS[detail.assignedToRole]
                            : 'Chưa phân công')}
                      </b>
                      {detail.updatedAt && (
                        <span className="text-slate-400 tabular-nums">
                          {' '}
                          · Cập nhật: {formatDateTime(detail.updatedAt)}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-800 space-y-2">
                    {detail.triggerLabSample ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <b>
                              Nguồn phát sinh (
                              {TRIGGER_SOURCE_LABELS[detail.triggerSource] || detail.triggerSource}):
                            </b>{' '}
                            Mẫu <b className="text-slate-900">{detail.triggerLabSample.sampleCode}</b> (
                            {SAMPLE_TYPE_LABELS[detail.triggerLabSample.sampleType] ||
                              detail.triggerLabSample.sampleType}
                            ) tại <b>{detail.triggerLabSample.plant?.name || detail.plant?.name}</b>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                              Vượt:{' '}
                              {
                                detail.triggerLabSample.results.filter((r: any) => !r.isCompliant)
                                  .length
                              }
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold">
                              Đạt:{' '}
                              {
                                detail.triggerLabSample.results.filter((r: any) => r.isCompliant)
                                  .length
                              }
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {[...detail.triggerLabSample.results]
                            .sort((a: any, b: any) => Number(a.isCompliant) - Number(b.isCompliant))
                            .map((r: any) => (
                              <span
                                key={r.id}
                                title={`Ngưỡng áp dụng: ${r.appliedThresholdText}`}
                                className={`px-2 py-0.5 rounded border text-[11px] tabular-nums ${
                                  r.isCompliant
                                    ? 'bg-emerald-50/80 border-emerald-200 text-emerald-800'
                                    : 'bg-rose-50 border-rose-300 text-rose-800 font-bold'
                                }`}
                              >
                                {getParameterLabel(r.parameterCode)}: {r.textValue ?? r.value}{' '}
                                {r.unit !== '–' ? r.unit : ''}
                                {!r.isCompliant && (
                                  <span className="font-normal text-rose-600">
                                    {' '}
                                    (ngưỡng {r.appliedThresholdText})
                                  </span>
                                )}
                              </span>
                            ))}
                        </div>

                        <div className="text-[11px] text-slate-500">
                          Đơn vị xét nghiệm: <b>{detail.triggerLabSample.labUnit}</b> · Lấy mẫu:{' '}
                          {formatDateTime(detail.triggerLabSample.sampledAt)} · Mở sự cố:{' '}
                          {formatDateTime(detail.createdAt)}
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <b>
                            Nguồn phát sinh (
                            {TRIGGER_SOURCE_LABELS[detail.triggerSource] || detail.triggerSource}):
                          </b>{' '}
                          {detail.triggerSummary}
                        </div>
                        {detail.appliedThresholdText && (
                          <div className="flex flex-wrap items-center gap-2 text-slate-500 pt-0.5">
                            {detail.parameterCode && (
                              <span className="px-2 py-0.5 rounded border border-rose-300 bg-rose-50 text-rose-800 text-[11px] font-bold">
                                {getParameterLabel(detail.parameterCode)} · Ngưỡng:{' '}
                                {detail.appliedThresholdText}
                              </span>
                            )}
                            <span>
                              Trạm: <b>{detail.station?.code || 'N/A'}</b> · Thời điểm mở:{' '}
                              {formatDateTime(detail.createdAt)}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Stability & Close Eligibility Box */}
                {detail.stabilityCheck?.checked && (
                  <div
                    className={`rounded-lg border p-3 text-xs flex items-start gap-2.5 ${
                      detail.stabilityCheck.meetsSixHourRule ||
                      detail.stabilityCheck.recentLabPassing
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Kiểm tra điều kiện đóng sự cố</div>
                      <div>{detail.stabilityCheck.note}</div>
                      {detail.stabilityCheck.recentLabPassing && (
                        <div className="font-semibold mt-0.5">
                          ✓ Có mẫu xét nghiệm phòng lab sau sự cố đạt chuẩn.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {actionMessage && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 font-medium">
                    {actionMessage}
                  </div>
                )}
                {actionError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
                    {actionError}
                  </div>
                )}

                {/* Workflow Action Area */}
                {detail.workflowStatus !== 'CLOSED' ? (
                  <div className="space-y-4">
                    {/* Assign Section */}
                    {user?.roleMeta.canAssignIncident && (
                      <div className="rounded-lg border border-slate-200 p-4 space-y-2.5 text-xs">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-sky-600" />
                          Giao việc / Chỉ đạo xử lý
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={assignRole}
                            onChange={(e) => setAssignRole(e.target.value)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                          >
                            <option value="UTILITY">Đơn vị cấp nước</option>
                            <option value="OPERATOR">Đơn vị vận hành</option>
                            <option value="HEALTH_AUTHORITY">Cơ quan Y tế</option>
                            <option value="WATER_AUTHORITY">CQ Quản lý cấp nước</option>
                          </select>
                          <input
                            placeholder="Nhập yêu cầu cụ thể cho đơn vị xử lý (VD: Kiểm tra đầu đo, báo cáo trước 18h)..."
                            value={assignNote}
                            onChange={(e) => setAssignNote(e.target.value)}
                            className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 sm:py-1.5"
                          />
                        </div>
                        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                          <button
                            type="button"
                            onClick={() => assignMut.mutate()}
                            disabled={assignMut.isPending}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white px-3.5 py-2.5 sm:py-1.5 font-semibold disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" />{' '}
                            {assignMut.isPending ? 'Đang giao việc...' : 'Giao việc'}
                          </button>

                          {detail.canUndoAssign && (
                            <button
                              type="button"
                              onClick={() => setShowUndoAssign((prev) => !prev)}
                              disabled={undoAssignMut.isPending}
                              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 px-3.5 py-2.5 sm:py-1.5 font-semibold disabled:opacity-50"
                            >
                              <Undo2 className="w-3.5 h-3.5" /> Hoàn tác giao việc
                            </button>
                          )}
                        </div>

                        {showUndoAssign && detail.canUndoAssign && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                            <div className="text-[11px] font-semibold text-amber-900">
                              Thu hồi lệnh giao việc từ{' '}
                              <b>
                                {detail.assignedToUser?.fullName ||
                                  (detail.assignedToRole
                                    ? ROLE_SHORT_LABELS[detail.assignedToRole]
                                    : 'đơn vị hiện tại')}
                              </b>
                              ? Hệ thống sẽ khôi phục phân công trước đó (hoặc về Chưa phân công) và ghi Audit Log.
                            </div>
                            <input
                              placeholder="Lý do hoàn tác (không bắt buộc, VD: Giao nhầm đơn vị phụ trách)..."
                              value={undoReason}
                              onChange={(e) => setUndoReason(e.target.value)}
                              className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => undoAssignMut.mutate()}
                                disabled={undoAssignMut.isPending}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 font-semibold disabled:opacity-50"
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                {undoAssignMut.isPending ? 'Đang thu hồi...' : 'Xác nhận hoàn tác'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowUndoAssign(false);
                                  setUndoReason('');
                                }}
                                className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-600"
                              >
                                Hủy
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Explanation & Corrective Action */}
                    {(user?.roleMeta.canSubmitExplanation ||
                      user?.role === 'WATER_AUTHORITY' ||
                      user?.role === 'HEALTH_AUTHORITY') && (
                      <div className="rounded-lg border border-slate-200 p-4 space-y-2.5 text-xs">
                        <div className="font-bold text-slate-900">
                          Giải trình, khắc phục & nộp bằng chứng chờ xác minh
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Giải trình nguyên nhân sự cố..."
                          value={explanation}
                          onChange={(e) => setExplanation(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                        <textarea
                          rows={2}
                          placeholder="Biện pháp đã khắc phục..."
                          value={correctiveAction}
                          onChange={(e) => setCorrectiveAction(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                        <input
                          placeholder="Bằng chứng (biên bản, mã mẫu lab đạt, thời gian ổn định)..."
                          value={verificationEvidence}
                          onChange={(e) => setVerificationEvidence(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                        <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                          <button
                            onClick={() => progressMut.mutate('IN_PROGRESS' as IncidentWorkflowStatus)}
                            disabled={progressMut.isPending}
                            className="w-full sm:w-auto rounded-lg border border-sky-300 bg-sky-50 text-sky-800 px-3.5 py-2.5 sm:py-1.5 font-semibold hover:bg-sky-100"
                          >
                            Lưu giải trình (Đang xử lý)
                          </button>
                          <button
                            onClick={() =>
                              progressMut.mutate('PENDING_VERIFICATION' as IncidentWorkflowStatus)
                            }
                            disabled={progressMut.isPending}
                            className="w-full sm:w-auto rounded-lg bg-sky-600 text-white px-3.5 py-2.5 sm:py-1.5 font-semibold hover:bg-sky-700"
                          >
                            Chuyển Chờ xác minh
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Verify & Close (strictly gated per PRD Sec 2 & 5.3) */}
                    {canCloseCurrentIncident ? (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5 text-xs">
                        <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-emerald-700" />
                          Xác minh & Đóng sự cố (Ghi Audit Log)
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Bắt buộc nhập căn cứ xác minh / đóng sự cố (VD: Dữ liệu ổn định ≥ 6h và mẫu lab đạt)..."
                          value={closeBasis}
                          onChange={(e) => {
                            setCloseBasis(e.target.value);
                            if (closeBasisError && e.target.value.trim().length >= 5) {
                              setCloseBasisError(null);
                            }
                          }}
                          className={`w-full rounded-lg border bg-white px-3 py-2 focus:outline-none ${
                            closeBasisError
                              ? 'border-rose-400 ring-2 ring-rose-500/20'
                              : 'border-slate-300 focus:border-emerald-500'
                          }`}
                        />
                        {closeBasisError ? (
                          <div className="text-[11px] font-medium text-rose-600">
                            {closeBasisError}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500">
                            Nhập căn cứ xác minh (tối thiểu 5 ký tự) rồi bấm nút xác nhận bên dưới.
                          </div>
                        )}
                        <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (closeBasis.trim().length < 5) {
                                setCloseBasisError(
                                  'Vui lòng nhập căn cứ xác minh / lý do đóng sự cố (tối thiểu 5 ký tự).',
                                );
                                return;
                              }
                              setCloseBasisError(null);
                              verifyCloseMut.mutate(true);
                            }}
                            disabled={verifyCloseMut.isPending}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2.5 sm:py-1.5 font-semibold disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Xác minh ĐẠT & Đóng sự cố
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (closeBasis.trim().length < 5) {
                                setCloseBasisError(
                                  'Vui lòng nhập lý do chưa đạt (tối thiểu 5 ký tự) trước khi trả lại Đang xử lý.',
                                );
                                return;
                              }
                              setCloseBasisError(null);
                              verifyCloseMut.mutate(false);
                            }}
                            disabled={verifyCloseMut.isPending}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 px-3.5 py-2.5 sm:py-1.5 font-semibold disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Chưa đạt — Trả lại Đang xử lý
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-500">
                        {user?.role === 'CUSTOMER'
                          ? 'Tài khoản Lãnh đạo tỉnh có quyền theo dõi và chỉ đạo xử lý; quyền xác minh đóng sự cố thuộc cơ quan chuyên môn.'
                          : detail.category === 'MICROBIOLOGY'
                            ? 'Sự cố vi sinh thuộc thẩm quyền xác minh và đóng của Cơ quan Y tế (CDC / Sở Y tế).'
                            : 'Sự cố hóa lý / vận hành thuộc thẩm quyền xác minh và đóng của Cơ quan Quản lý cấp nước (Sở Xây dựng).'}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 space-y-1">
                    <div className="font-bold">
                      Sự cố đã được ĐÓNG bởi {detail.closedBy?.fullName} lúc{' '}
                      {formatDateTime(detail.closedAt)}
                    </div>
                    <div>Căn cứ đóng: {detail.closeBasis}</div>
                    {detail.verificationEvidence && (
                      <div>Bằng chứng: {detail.verificationEvidence}</div>
                    )}
                  </div>
                )}

                {/* Follow-up Schedules (Microbio 2-sample or Physico 3-month!) */}
                {detail.followUps?.length > 0 && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/40 p-4 text-xs space-y-2">
                    <div className="font-bold text-sky-900 flex items-center gap-1.5">
                      <CalendarCheck className="w-4 h-4 text-sky-600" />
                      Lịch lấy mẫu xác minh / hậu kiểm tự động ({detail.followUps.length})
                    </div>
                    <div className="divide-y divide-sky-100">
                      {detail.followUps.map((fu: any) => (
                        <div key={fu.id} className="py-2 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-medium text-slate-800">{fu.title}</div>
                            <div className="text-[11px] text-slate-500">
                              Hạn lấy mẫu: {formatShortDate(fu.dueDate)}
                            </div>
                          </div>
                          <StatusBadge
                            tone={fu.status === 'COMPLETED' ? 'GREEN' : 'YELLOW'}
                            label={fu.status === 'COMPLETED' ? 'Đã lấy mẫu' : 'Chờ thực hiện'}
                            size="xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Alert Dispatch Log & Timeline */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-lg border border-slate-200 p-3.5">
                    <div className="font-bold text-slate-800 mb-2.5 flex items-center justify-between gap-2">
                      <span>Nhật ký xử lý ({detail.events.length} bước)</span>
                      <span className="text-[10px] font-medium text-slate-400">Mới nhất ở trên</span>
                    </div>
                    <div className="space-y-3">
                      {(() => {
                        const reversedEvents = [...detail.events].reverse();
                        const visibleEvents = showAllTimeline
                          ? reversedEvents
                          : reversedEvents.slice(0, 6);
                        return visibleEvents.map((ev: any, revIdx: number) => {
                          const stepNo = detail.events.length - revIdx;
                          return (
                            <div
                              key={ev.id}
                              className="relative pl-6 pb-2 border-l-2 border-sky-200 last:border-l-transparent ml-2"
                            >
                              <span
                                className={`absolute -left-[9px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white ${
                                  revIdx === 0 ? 'bg-sky-600 ring-2 ring-sky-200' : 'bg-slate-400'
                                }`}
                              >
                                {stepNo}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                {ev.toStatus && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-semibold text-sky-800">
                                    {ev.fromStatus && ev.fromStatus !== ev.toStatus
                                      ? `${WORKFLOW_STATUS_LABELS[ev.fromStatus as IncidentWorkflowStatus]} → ${WORKFLOW_STATUS_LABELS[ev.toStatus as IncidentWorkflowStatus]}`
                                      : WORKFLOW_STATUS_LABELS[ev.toStatus as IncidentWorkflowStatus]}
                                  </span>
                                )}
                                <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                                  {formatDateTime(ev.createdAt)}
                                </span>
                              </div>
                              <div className="font-semibold text-slate-900 leading-snug">
                                {formatTimelineAction(ev.action)}
                              </div>
                              {ev.note && (
                                <div className="mt-1 rounded bg-slate-50 border border-slate-100 px-2 py-1 text-[11px] text-slate-700 leading-snug">
                                  {ev.note}
                                </div>
                              )}
                              <div className="text-[10px] text-slate-500 mt-1">
                                Thực hiện:{' '}
                                <b className="text-slate-700">
                                  {ev.actor?.fullName || 'Hệ thống tự động'}
                                </b>
                                {ev.actor?.role && (
                                  <span> ({ROLE_SHORT_LABELS[ev.actor.role] || ev.actor.role})</span>
                                )}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                    {detail.events.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setShowAllTimeline((prev) => !prev)}
                        className="mt-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-slate-100"
                      >
                        {showAllTimeline
                          ? 'Thu gọn nhật ký'
                          : `Xem đầy đủ ${detail.events.length} bước xử lý`}
                      </button>
                    )}
                  </div>

                  <div className="rounded-lg border border-slate-200 p-3.5">
                    <div className="font-bold text-slate-800 mb-2.5 flex items-center gap-1">
                      <Bell className="w-3.5 h-3.5 text-amber-600" /> Lịch sử gửi cảnh báo
                    </div>
                    <div className="space-y-2">
                      {detail.notifications.length === 0 ? (
                        <div className="text-slate-400">Chưa có bản ghi thông báo.</div>
                      ) : (
                        (showAllNotifications
                          ? detail.notifications
                          : detail.notifications.slice(0, 6)
                        ).map((n: any) => (
                          <div key={n.id} className="rounded bg-slate-50 p-2.5 border border-slate-100">
                            <div className="flex justify-between font-semibold gap-2">
                              <span>
                                {NOTIF_CHANNEL_LABELS[n.channel] || n.channel} → {n.recipientName}
                              </span>
                              <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                                {formatDateTime(n.sentAt)}
                              </span>
                            </div>
                            {renderNotificationContent(n.message)}
                          </div>
                        ))
                      )}
                    </div>
                    {detail.notifications.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setShowAllNotifications((prev) => !prev)}
                        className="mt-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-slate-100"
                      >
                        {showAllNotifications
                          ? 'Thu gọn thông báo'
                          : `Xem đầy đủ ${detail.notifications.length} thông báo`}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CITIZEN COMPLAINTS (K9) */}
      {activeTab === 'complaints' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs text-slate-500">
              Tổng hợp phản ánh chất lượng nước qua Đường dây nóng, Zalo OA, Tổng đài 1022
            </div>
            {(user?.roleMeta.canManageComplaints || user?.role === 'CUSTOMER') && (
              <button
                onClick={() => {
                  setComplaintForm((p) => ({
                    ...p,
                    areaId: p.areaId || user?.areaId || '',
                    receivedAt: getNowLocalInput(),
                  }));
                  setShowComplaintModal(true);
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2.5 sm:py-2 text-xs font-semibold shrink-0"
              >
                <Plus className="w-4 h-4" /> Ghi nhận phản ánh
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
            {(complaints ?? []).map((c: any) => (
              <div
                key={c.id}
                className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <MessageSquareWarning className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-bold text-slate-900">{c.code}</span>
                    <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold">
                      {COMPLAINT_CHANNEL_LABELS[c.channel] || c.channel}
                    </span>
                    <StatusBadge
                      tone={c.status === 'RESOLVED' ? 'GREEN' : c.status === 'IN_PROGRESS' ? 'INFO' : 'YELLOW'}
                      label={
                        c.status === 'RESOLVED'
                          ? 'Đã xử lý'
                          : c.status === 'IN_PROGRESS'
                            ? 'Đang xử lý'
                            : 'Mới tiếp nhận'
                      }
                      size="xs"
                    />
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums">
                      <Clock className="w-3 h-3 text-slate-400" />
                      Tiếp nhận: <b className="text-slate-700">{formatDateTime(c.createdAt)}</b>
                    </span>
                  </div>
                  <div className="font-medium text-slate-900">{c.content}</div>
                  <div className="text-[11px] text-slate-500">
                    Người phản ánh: <b>{c.reporterName}</b> ({c.reporterPhone}) · {c.address} (
                    {c.area?.name})
                  </div>
                  {c.resolutionNote && (
                    <div className="text-[11px] text-emerald-700">
                      Kết quả xử lý: {c.resolutionNote}
                      {c.resolvedAt && (
                        <span className="text-slate-500 ml-1.5">
                          (Xong lúc {formatDateTime(c.resolvedAt)})
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {user?.roleMeta.canManageComplaints && c.status !== 'RESOLVED' && (
                  <div className="flex gap-2 shrink-0">
                    {c.status === 'NEW' && (
                      <button
                        onClick={() => updateComplaintMut.mutate({ id: c.id, status: 'IN_PROGRESS' })}
                        className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-700 font-semibold"
                      >
                        Tiếp nhận
                      </button>
                    )}
                    <button
                      onClick={() =>
                        updateComplaintMut.mutate({
                          id: c.id,
                          status: 'RESOLVED',
                          resolutionNote: 'Đã kiểm tra thực địa và phản hồi người dân.',
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                    >
                      Đánh dấu đã xử lý
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create Complaint Modal */}
      {showComplaintModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              createComplaintMut.mutate(complaintForm);
            }}
            className="bg-white rounded-xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-3 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">Ghi nhận phản ánh người dân</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold mb-1">Kênh tiếp nhận</label>
                <select
                  value={complaintForm.channel}
                  onChange={(e) => setComplaintForm((p) => ({ ...p, channel: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="HOTLINE">Đường dây nóng</option>
                  <option value="ZALO_OA">Zalo OA</option>
                  <option value="PORTAL_1022">Tổng đài 1022</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Địa bàn</label>
                <select
                  required
                  value={complaintForm.areaId || user?.areaId || ''}
                  onChange={(e) => setComplaintForm((p) => ({ ...p, areaId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="">-- Chọn địa bàn --</option>
                  {(catalog?.areas ?? []).map((a: any) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày giờ tiếp nhận phản ánh</label>
              <input
                type="datetime-local"
                required
                value={complaintForm.receivedAt}
                onChange={(e) => setComplaintForm((p) => ({ ...p, receivedAt: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 tabular-nums"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Họ tên người dân"
                value={complaintForm.reporterName}
                onChange={(e) => setComplaintForm((p) => ({ ...p, reporterName: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                required
                placeholder="Số điện thoại"
                value={complaintForm.reporterPhone}
                onChange={(e) => setComplaintForm((p) => ({ ...p, reporterPhone: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
            </div>
            <input
              required
              placeholder="Địa chỉ cụ thể"
              value={complaintForm.address}
              onChange={(e) => setComplaintForm((p) => ({ ...p, address: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <textarea
              required
              rows={3}
              placeholder="Nội dung phản ánh chất lượng nước..."
              value={complaintForm.content}
              onChange={(e) => setComplaintForm((p) => ({ ...p, content: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowComplaintModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 text-white font-semibold"
              >
                Lưu phản ánh
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

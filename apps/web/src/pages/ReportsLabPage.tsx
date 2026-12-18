import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  GitCompareArrows,
  History,
  Pencil,
  Upload,
  X,
} from 'lucide-react';
import { GROUP_A_PARAMETERS, evaluateCompliance } from '@water/shared';
import { apiClient, formatDateTime, formatShortDate } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import {
  AUDIT_ACTION_LABELS,
  INPUT_CHANNEL_LABELS,
  ROLE_SHORT_LABELS,
  SAMPLE_TYPE_LABELS,
  getNowLocalInput,
  getParameterLabel,
} from '../utils/labels';

export function ReportsLabPage() {
  const [tab, setTab] = useState<'lab' | 'k8' | 'export' | 'audit'>('lab');
  const [periodType, setPeriodType] = useState<'week' | 'month' | 'quarter'>('month');
  const [plantId, setPlantId] = useState('');
  const [sampleType, setSampleType] = useState('EXTERNAL_INSPECTION');
  const [sampledAt, setSampledAt] = useState(getNowLocalInput());
  const [labUnit, setLabUnit] = useState('Trung tâm Kiểm soát Bệnh tật (CDC) Thanh Hóa');
  const [note, setNote] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditSort, setAuditSort] = useState<'newest' | 'oldest' | 'action_asc' | 'action_desc' | 'user_asc'>('newest');
  const [paramSort, setParamSort] = useState<'name_asc' | 'name_desc' | 'source'>('name_asc');
  const [editingParam, setEditingParam] = useState<any | null>(null);
  const [paramForm, setParamForm] = useState({
    minValue: '',
    maxValue: '',
    thresholdDisplay: '',
    wqciWeight: '1',
    reason: '',
  });
  const [paramValues, setParamValues] = useState<Record<string, string>>({
    PH: '7.2',
    TURBIDITY: '0.6',
    FREE_CHLORINE: '0.5',
    TOTAL_COLIFORM: '0',
    ECOLI: '0',
    COLOR: '5',
    ODOR: 'Không có mùi lạ',
    ARSENIC: '0.002',
    PERMANGANATE: '0.9',
    AMMONIUM: '0.2',
  });
  const [submitBanner, setSubmitBanner] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'excel' | 'pdf' | null>(null);
  const [showAllLabSamples, setShowAllLabSamples] = useState(false);
  const [auditVisibleCount, setAuditVisibleCount] = useState(10);

  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: catalog } = useQuery({
    queryKey: ['incidents-catalog'],
    queryFn: async () => (await apiClient.get('/incidents/meta/catalog')).data,
  });

  const { data: labSamples } = useQuery({
    queryKey: ['lab-samples'],
    queryFn: async () => (await apiClient.get('/reports/lab-samples')).data,
  });

  const { data: k8Data } = useQuery({
    queryKey: ['k8-comparison'],
    queryFn: async () => (await apiClient.get('/reports/k8-comparison')).data,
  });

  const { data: summaryReport } = useQuery({
    queryKey: ['report-summary', periodType],
    queryFn: async () =>
      (await apiClient.get('/reports/summary', { params: { periodType } })).data,
  });

  const { data: followUps } = useQuery({
    queryKey: ['follow-ups'],
    queryFn: async () => (await apiClient.get('/reports/follow-ups')).data,
  });

  const { data: auditLogs } = useQuery({
    queryKey: ['audit-logs', auditActionFilter],
    enabled: tab === 'audit',
    queryFn: async () =>
      (
        await apiClient.get('/audit/logs', {
          params: { action: auditActionFilter || undefined },
        })
      ).data,
  });

  const { data: parameterConfigs } = useQuery({
    queryKey: ['parameter-configs'],
    enabled: tab === 'audit',
    queryFn: async () => (await apiClient.get('/audit/parameters')).data,
  });

  const sortedAuditActionEntries = useMemo(
    () =>
      Object.entries(AUDIT_ACTION_LABELS).sort(([, a], [, b]) =>
        a.localeCompare(b, 'vi', { sensitivity: 'base' }),
      ),
    [],
  );

  const sortedAuditLogs = useMemo(() => {
    const list = [...(auditLogs ?? [])];
    const viCmp = (a: string, b: string) => a.localeCompare(b, 'vi', { sensitivity: 'base' });
    if (auditSort === 'oldest') {
      list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (auditSort === 'action_asc') {
      list.sort((a, b) =>
        viCmp(AUDIT_ACTION_LABELS[a.action] || a.action, AUDIT_ACTION_LABELS[b.action] || b.action),
      );
    } else if (auditSort === 'action_desc') {
      list.sort((a, b) =>
        viCmp(AUDIT_ACTION_LABELS[b.action] || b.action, AUDIT_ACTION_LABELS[a.action] || a.action),
      );
    } else if (auditSort === 'user_asc') {
      list.sort((a, b) => viCmp(a.userName || '', b.userName || ''));
    } else {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return list;
  }, [auditLogs, auditSort]);

  const sortedParameterConfigs = useMemo(() => {
    const list = [...(parameterConfigs ?? [])];
    const viCmp = (a: string, b: string) => a.localeCompare(b, 'vi', { sensitivity: 'base' });
    if (paramSort === 'name_desc') {
      list.sort((a, b) => viCmp(b.name || '', a.name || ''));
    } else if (paramSort === 'source') {
      list.sort(
        (a, b) =>
          (a.sourceType || '').localeCompare(b.sourceType || '') || viCmp(a.name || '', b.name || ''),
      );
    } else {
      list.sort((a, b) => viCmp(a.name || '', b.name || ''));
    }
    return list;
  }, [parameterConfigs, paramSort]);

  const allPlants = (catalog?.utilities ?? [])
    .filter((u: any) =>
      user?.role === 'UTILITY' && user.utilityId ? u.id === user.utilityId : true,
    )
    .flatMap((u: any) =>
      u.plants.map((p: any) => ({ ...p, utilityName: u.name })),
    );

  const effectivePlantId = plantId || allPlants[0]?.id || '';
  const canInputLab =
    user?.roleMeta.canInputExternalLab ||
    user?.roleMeta.canInputInternalLab ||
    user?.role === 'WATER_AUTHORITY';

  const createLabMut = useMutation({
    mutationFn: async () => {
      const results = GROUP_A_PARAMETERS.map((def) =>
        def.textRule
          ? { parameterCode: def.code, textValue: paramValues[def.code] || 'Không có mùi lạ' }
          : { parameterCode: def.code, value: Number(paramValues[def.code]) },
      );
      return (
        await apiClient.post('/reports/lab-samples', {
          plantId: effectivePlantId,
          sampleType: user?.role === 'UTILITY' ? 'INTERNAL_CHECK' : sampleType,
          sampledAt: sampledAt ? new Date(sampledAt).toISOString() : new Date().toISOString(),
          labUnit,
          note,
          results,
        })
      ).data;
    },
    onSuccess: (res: any) => {
      setNote('');
      if (res.incidentCreated) {
        setSubmitBanner(
          `Đã lưu mẫu ${res.sample.sampleCode} (KHÔNG ĐẠT) → Hệ thống tự động mở sự cố Đỏ ${res.incidentCreated.code} trong phân hệ Sự cố & Xử lý.`,
        );
      } else {
        setSubmitBanner(`Đã lưu mẫu ${res.sample.sampleCode} — 10/10 chỉ tiêu nhóm A ĐẠT CHUẨN.`);
      }
      queryClient.invalidateQueries({ queryKey: ['lab-samples'] });
      queryClient.invalidateQueries({ queryKey: ['incidents-list'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const importExcelMut = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return (await apiClient.post('/reports/lab-samples/import-excel', form)).data;
    },
    onSuccess: (res: any) => {
      setSubmitBanner(
        `Đã import ${res.importedCount} mẫu từ Excel (Phát sinh ${res.incidentsTriggered} sự cố Đỏ).`,
      );
      queryClient.invalidateQueries({ queryKey: ['lab-samples'] });
      queryClient.invalidateQueries({ queryKey: ['incidents-list'] });
    },
  });

  const updateParamMut = useMutation({
    mutationFn: async () =>
      (
        await apiClient.patch(`/audit/parameters/${editingParam.code}`, {
          minValue: paramForm.minValue === '' ? null : Number(paramForm.minValue),
          maxValue: paramForm.maxValue === '' ? null : Number(paramForm.maxValue),
          thresholdDisplay: paramForm.thresholdDisplay,
          wqciWeight: Number(paramForm.wqciWeight) || 1,
          reason: paramForm.reason,
        })
      ).data,
    onSuccess: () => {
      setEditingParam(null);
      queryClient.invalidateQueries({ queryKey: ['parameter-configs'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
  });

  const completeFollowUpMut = useMutation({
    mutationFn: async (id: string) =>
      (await apiClient.patch(`/reports/follow-ups/${id}/complete`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
  });

  const downloadFile = async (url: string, filename: string, kind: 'excel' | 'pdf') => {
    setDownloading(kind);
    try {
      const res = await apiClient.get(url, { responseType: 'blob' });
      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(blobUrl);
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Báo cáo định kỳ, Xét nghiệm ngoại kiểm & Đối chiếu dữ liệu
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Nhập nội kiểm/ngoại kiểm (thủ công, Excel, API), đối chiếu đa nguồn, xuất Excel/PDF và tra cứu
            Audit Log
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1 bg-slate-100 p-1 rounded-lg text-xs w-full md:w-auto shrink-0">
          {[
            { k: 'lab', label: 'Xét nghiệm Lab', icon: FlaskConical },
            { k: 'k8', label: `Đối chiếu (${k8Data?.warningCount ?? 0} lệch)`, icon: GitCompareArrows },
            { k: 'export', label: 'Xuất Báo cáo', icon: FileSpreadsheet },
            { k: 'audit', label: 'Audit & Ngưỡng', icon: History },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.k}
                onClick={() => setTab(t.k as any)}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-md font-bold transition ${
                  tab === t.k ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: LAB SAMPLES */}
      {tab === 'lab' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Manual + Excel Input */}
          <div className="xl:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Nhập kết quả xét nghiệm 10 chỉ tiêu nhóm A
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile('/reports/lab-template', 'mau-nhap-xet-nghiem-nhom-A.xlsx', 'excel')
                  }
                  className="text-[11px] font-semibold text-sky-600 hover:underline inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Tải mẫu Excel
                </button>
              </div>

              {submitBanner && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-sky-900 font-medium">
                  {submitBanner}
                </div>
              )}

              {!canInputLab ? (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 text-slate-500">
                  Tài khoản hiện tại có quyền tra cứu kết quả xét nghiệm; chức năng nhập liệu dành
                  cho <b>Cơ quan Y tế</b> (ngoại kiểm), <b>Cơ quan Quản lý cấp nước</b> và{' '}
                  <b>Đơn vị cấp nước</b> (nội kiểm).
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Nhà máy nước</label>
                      <select
                        value={effectivePlantId}
                        onChange={(e) => setPlantId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      >
                        {allPlants.map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.utilityName})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Loại mẫu</label>
                      <select
                        value={user?.role === 'UTILITY' ? 'INTERNAL_CHECK' : sampleType}
                        disabled={user?.role === 'UTILITY'}
                        onChange={(e) => setSampleType(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      >
                        <option value="EXTERNAL_INSPECTION">Ngoại kiểm (Cơ quan Y tế)</option>
                        <option value="INTERNAL_CHECK">Nội kiểm (Đơn vị cấp nước)</option>
                        <option value="RECHECK_RESERVOIR">Tái kiểm tại bể chứa</option>
                        <option value="RECHECK_TAP">Tái kiểm tại vòi hộ dân</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Ngày giờ lấy mẫu
                      </label>
                      <input
                        type="datetime-local"
                        value={sampledAt}
                        onChange={(e) => setSampledAt(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Phòng thí nghiệm / Đơn vị thực hiện
                      </label>
                      <input
                        value={labUnit}
                        onChange={(e) => setLabUnit(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    {GROUP_A_PARAMETERS.map((p) => {
                      const valStr = paramValues[p.code] ?? '';
                      const ok = evaluateCompliance({
                        parameterCode: p.code,
                        value: p.textRule ? null : Number(valStr),
                        textValue: p.textRule ? valStr : null,
                      });
                      return (
                        <div
                          key={p.code}
                          className={`rounded-lg border border-slate-200 p-2 bg-slate-50/50 ${
                            p.textRule ? 'col-span-2 sm:col-span-1' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <span className="font-semibold text-slate-800 truncate">{p.name}</span>
                            <span
                              className={`font-bold ${ok ? 'text-emerald-600' : 'text-rose-600'}`}
                            >
                              {ok ? 'Đạt' : 'Vượt'}
                            </span>
                          </div>
                          <input
                            type={p.textRule ? 'text' : 'number'}
                            step="any"
                            value={valStr}
                            onChange={(e) =>
                              setParamValues((prev) => ({ ...prev, [p.code]: e.target.value }))
                            }
                            className={`w-full rounded border px-2 py-1 text-xs bg-white tabular-nums ${
                              ok ? 'border-slate-300' : 'border-rose-400 bg-rose-50/30'
                            }`}
                          />
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            Ngưỡng: {p.thresholdDisplay}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <input
                    placeholder="Ghi chú mẫu xét nghiệm..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />

                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      disabled={createLabMut.isPending || !effectivePlantId}
                      onClick={() => createLabMut.mutate()}
                      className="w-full sm:w-auto rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2.5 sm:py-2 font-semibold disabled:opacity-50 text-center"
                    >
                      {createLabMut.isPending ? 'Đang lưu...' : 'Lưu kết quả xét nghiệm'}
                    </button>

                    <label className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2.5 sm:py-2 font-semibold text-slate-700 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-sky-600" />
                      Import Excel (.xlsx)
                      <input
                        type="file"
                        accept=".xlsx"
                        className="hidden"
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                          const file = e.target.files?.[0];
                          if (file) importExcelMut.mutate(file);
                        }}
                      />
                    </label>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Lab Samples List */}
          <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800 flex items-center justify-between gap-2">
              <span>Danh sách phiếu kết quả xét nghiệm ({labSamples?.length ?? 0})</span>
              {(labSamples?.length ?? 0) > 6 && (
                <span className="text-[11px] font-medium text-slate-500">
                  Hiển thị {showAllLabSamples ? labSamples.length : 6}/{labSamples.length} phiếu
                </span>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {(showAllLabSamples ? (labSamples ?? []) : (labSamples ?? []).slice(0, 6)).map((ls: any) => (
                <div key={ls.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{ls.sampleCode}</span>
                      <StatusBadge
                        tone={ls.overallCompliant ? 'GREEN' : 'RED'}
                        label={ls.overallCompliant ? 'Đạt chuẩn' : 'Vượt ngưỡng'}
                        size="xs"
                      />
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                        {SAMPLE_TYPE_LABELS[ls.sampleType] || ls.sampleType} ·{' '}
                        {INPUT_CHANNEL_LABELS[ls.inputChannel] || ls.inputChannel}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Lấy mẫu: {formatDateTime(ls.sampledAt)}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    <b>{ls.plant?.name}</b> ({ls.utility?.name}) — {ls.labUnit}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ls.results.map((r: any) => (
                      <span
                        key={r.id}
                        className={`px-2 py-0.5 rounded border text-[11px] tabular-nums ${
                          r.isCompliant
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-300 text-rose-800 font-bold'
                        }`}
                      >
                        {getParameterLabel(r.parameterCode)}: {r.textValue ?? r.value}{' '}
                        {r.unit !== '–' ? r.unit : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {(labSamples?.length ?? 0) > 6 && (
              <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllLabSamples((prev) => !prev)}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-800"
                >
                  {showAllLabSamples
                    ? 'Thu gọn danh sách'
                    : `Xem thêm ${labSamples.length - 6} phiếu kết quả khác`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: K8 DATA RECONCILIATION */}
      {tab === 'k8' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3 text-xs text-sky-900">
            <b>Nguyên tắc đối chiếu đa nguồn:</b> So sánh dữ liệu tại cùng điểm đo và khung giờ giữa{' '}
            <b>Trạm IoT độc lập</b>, <b>SCADA tự báo cáo</b> và <b>Ngoại kiểm Y tế</b>. Hệ thống
            cảnh báo khi độ lệch tuyệt đối vượt quá <b>2 lần sai số kỹ thuật thiết bị</b>.
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
            <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500">Tổng cặp đối chiếu (7 ngày)</div>
              <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1">{k8Data?.totalCompared ?? 0}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500">Điểm lệch &gt;2× sai số</div>
              <div className="text-xl sm:text-2xl font-bold tabular-nums text-amber-700 mt-1">
                {k8Data?.warningCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500">Tỷ lệ cảnh báo lệch</div>
              <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {k8Data?.warningRatePercent ?? 0}%
              </div>
            </div>
          </div>

          {/* Mobile K8 Cards (< md) */}
          <div className="md:hidden space-y-2.5">
            {(k8Data?.items ?? []).map((row: any) => (
              <div
                key={row.id}
                className={`rounded-xl border p-3.5 shadow-xs space-y-2 text-xs ${
                  row.isWarning ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">
                      {row.stationCode} · {row.parameterName}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{row.utilityName}</div>
                  </div>
                  <StatusBadge
                    tone={row.isWarning ? 'YELLOW' : 'GREEN'}
                    label={row.isWarning ? 'Lệch > 2×' : 'Trong sai số'}
                    size="xs"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-lg bg-white border border-slate-200/80 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">IoT độc lập</div>
                    <div className="font-bold tabular-nums text-slate-900 mt-0.5">
                      {row.independentIotValue} {row.unit !== '–' ? row.unit : ''}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200/80 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">SCADA tự BC</div>
                    <div className="font-semibold tabular-nums text-slate-800 mt-0.5">
                      {row.selfReportedScadaValue} {row.unit !== '–' ? row.unit : ''}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200/80 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">Ngoại kiểm</div>
                    <div className="font-semibold tabular-nums text-sky-700 mt-0.5">
                      {row.externalLabValue !== null ? row.externalLabValue : '—'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5 tabular-nums">
                  <span>
                    Độ lệch: <b className="text-slate-800">{row.absDiff}</b> / ≤ {row.allowedLimit ?? '—'}
                  </span>
                  <span>{formatDateTime(row.measuredAt)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop K8 Table (>= md) */}
          <div className="hidden md:block rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                    <th className="py-3 px-4">Thời điểm</th>
                    <th className="py-3 px-4">Trạm & Đơn vị</th>
                    <th className="py-3 px-4">Thông số</th>
                    <th className="py-3 px-4">IoT độc lập</th>
                    <th className="py-3 px-4">SCADA tự báo cáo</th>
                    <th className="py-3 px-4">Ngoại kiểm Y tế</th>
                    <th className="py-3 px-4">Độ lệch / Giới hạn 2×</th>
                    <th className="py-3 px-4">Đánh giá đối chiếu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(k8Data?.items ?? []).map((row: any) => (
                    <tr key={row.id} className={row.isWarning ? 'bg-amber-50/40' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-4 tabular-nums">{formatDateTime(row.measuredAt)}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{row.stationCode}</div>
                        <div className="text-[11px] text-slate-500">{row.utilityName}</div>
                      </td>
                      <td className="py-2.5 px-4 font-semibold">{row.parameterName}</td>
                      <td className="py-2.5 px-4 font-bold tabular-nums">
                        {row.independentIotValue} {row.unit !== '–' ? row.unit : ''}
                      </td>
                      <td className="py-2.5 px-4 tabular-nums">
                        {row.selfReportedScadaValue} {row.unit !== '–' ? row.unit : ''}
                      </td>
                      <td className="py-2.5 px-4 tabular-nums text-sky-700">
                        {row.externalLabValue !== null ? row.externalLabValue : '—'}
                      </td>
                      <td className="py-2.5 px-4 tabular-nums">
                        <b>{row.absDiff}</b> / ≤ {row.allowedLimit ?? '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge
                          tone={row.isWarning ? 'YELLOW' : 'GREEN'}
                          label={row.isWarning ? 'Lệch > 2× sai số' : 'Trong sai số'}
                          size="xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EXPORT REPORTS & FOLLOW-UPS */}
      {tab === 'export' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {summaryReport?.periodLabel || 'Báo cáo định kỳ'}
                </h2>
                <p className="text-xs text-slate-500">
                  Số liệu xuất file khớp 100% với Dashboard · Ghi nhận Audit Log khi xuất báo cáo
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
                <select
                  value={periodType}
                  onChange={(e) => setPeriodType(e.target.value as any)}
                  className="w-full sm:w-auto rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold bg-white"
                >
                  <option value="week">Báo cáo Tuần (7 ngày)</option>
                  <option value="month">Báo cáo Tháng (30 ngày)</option>
                  <option value="quarter">Báo cáo Quý (90 ngày)</option>
                </select>
                <div className="grid grid-cols-2 sm:flex gap-2">
                  <button
                    disabled={downloading !== null}
                    onClick={() =>
                      downloadFile(
                        `/reports/export/excel?periodType=${periodType}`,
                        `bao-cao-nuoc-sach-thanh-hoa-${periodType}.xlsx`,
                        'excel',
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2.5 sm:py-2 text-xs font-semibold"
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    {downloading === 'excel' ? 'Đang xuất...' : 'Xuất Excel'}
                  </button>
                  <button
                    disabled={downloading !== null}
                    onClick={() =>
                      downloadFile(
                        `/reports/export/pdf?periodType=${periodType}`,
                        `bao-cao-nuoc-sach-thanh-hoa-${periodType}.pdf`,
                        'pdf',
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2.5 sm:py-2 text-xs font-semibold"
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    {downloading === 'pdf' ? 'Đang xuất...' : 'Xuất PDF'}
                  </button>
                </div>
              </div>
            </div>

            {summaryReport && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="text-slate-500">WQCI trung bình</div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">
                    {summaryReport.provinceSummary.avgWqci !== null
                      ? `${summaryReport.provinceSummary.avgWqci}%`
                      : 'Không đủ DL'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="text-slate-500">Đơn vị vi phạm</div>
                  <div className="text-lg font-bold tabular-nums text-rose-600 mt-0.5">
                    {summaryReport.provinceSummary.violatingUtilitiesCount}/
                    {summaryReport.provinceSummary.utilitiesCount}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="text-slate-500">Mẫu lab không đạt</div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">
                    {summaryReport.provinceSummary.labFailingCount}/
                    {summaryReport.provinceSummary.labSamplesCount}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="text-slate-500">Cảnh báo lệch dữ liệu</div>
                  <div className="text-lg font-bold tabular-nums text-amber-700 mt-0.5">
                    {summaryReport.provinceSummary.k8WarningCount}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Follow-up Sampling Schedules */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Lịch lấy mẫu hậu kiểm tự sinh từ các sự cố ({followUps?.length ?? 0})
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {(followUps ?? []).map((fu: any) => (
                <div
                  key={fu.id}
                  className="px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{fu.title}</div>
                    <div className="text-[11px] text-slate-500">
                      Sự cố: <b>{fu.incident?.code}</b> · {fu.utility?.name} · Hạn:{' '}
                      <b>{formatShortDate(fu.dueDate)}</b>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge
                      tone={fu.status === 'COMPLETED' ? 'GREEN' : 'YELLOW'}
                      label={fu.status === 'COMPLETED' ? 'Hoàn thành' : 'Chờ lấy mẫu'}
                      size="xs"
                    />
                    {fu.status !== 'COMPLETED' &&
                      (user?.role === 'WATER_AUTHORITY' ||
                        user?.role === 'HEALTH_AUTHORITY' ||
                        user?.role === 'UTILITY') && (
                        <button
                          type="button"
                          disabled={completeFollowUpMut.isPending}
                          onClick={() => completeFollowUpMut.mutate(fu.id)}
                          className="rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition"
                        >
                          Xác nhận xong
                        </button>
                      )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT LOG & DRAFT THRESHOLDS */}
      {tab === 'audit' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">
                Nhật ký kiểm toán thao tác nhạy cảm (Audit Log)
              </span>
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:py-1 text-[11px] font-medium"
                >
                  <option value="">Tất cả thao tác</option>
                  {sortedAuditActionEntries.map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <select
                  value={auditSort}
                  onChange={(e) => setAuditSort(e.target.value as any)}
                  className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:py-1 text-[11px] font-medium"
                >
                  <option value="newest">Sắp xếp: Mới nhất</option>
                  <option value="oldest">Sắp xếp: Cũ nhất</option>
                  <option value="action_asc">Sắp xếp: Thao tác A → Z</option>
                  <option value="action_desc">Sắp xếp: Thao tác Z → A</option>
                  <option value="user_asc">Sắp xếp: Người thực hiện A → Z</option>
                </select>
              </div>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {sortedAuditLogs.length === 0 ? (
                <div className="p-8 text-center text-slate-400">Chưa có bản ghi phù hợp bộ lọc.</div>
              ) : (
                sortedAuditLogs.slice(0, auditVisibleCount).map((log: any) => (
                  <div key={log.id} className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-white text-[10px] font-bold">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </span>
                        <span className="font-bold text-slate-900">{log.entityId}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                    <div className="text-slate-600">{log.reason || '—'}</div>
                    <div className="text-[11px] text-slate-400">
                      Thực hiện bởi: <b className="text-slate-600">{log.userName}</b> (
                      {ROLE_SHORT_LABELS[log.userRole] || log.userRole})
                    </div>
                  </div>
                ))
              )}
            </div>
            {sortedAuditLogs.length > 10 && (
              <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 flex items-center justify-center gap-4 text-xs">
                {auditVisibleCount < sortedAuditLogs.length && (
                  <button
                    type="button"
                    onClick={() => setAuditVisibleCount((c) => c + 10)}
                    className="font-semibold text-sky-700 hover:text-sky-800"
                  >
                    Xem thêm ({sortedAuditLogs.length - auditVisibleCount} bản ghi)
                  </button>
                )}
                {auditVisibleCount > 10 && (
                  <button
                    type="button"
                    onClick={() => setAuditVisibleCount(10)}
                    className="font-semibold text-slate-500 hover:text-slate-700"
                  >
                    Thu gọn
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">Bảng ngưỡng quy chuẩn thông số nhóm A</span>
              <select
                value={paramSort}
                onChange={(e) => setParamSort(e.target.value as any)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium"
              >
                <option value="name_asc">Tên A → Z</option>
                <option value="name_desc">Tên Z → A</option>
                <option value="source">Theo nguồn đo</option>
              </select>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {sortedParameterConfigs.map((cfg: any) => (
                <div key={cfg.code} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{cfg.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {cfg.sourceType === 'IOT_AND_LAB' ? 'IoT & Xét nghiệm' : 'Xét nghiệm'} · Trọng
                      số WQCI: <b>×{cfg.wqciWeight}</b>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right">
                      <div className="font-bold text-sky-800 tabular-nums">
                        {cfg.thresholdDisplay}
                      </div>
                      <div className="text-[10px] text-slate-500">Nhóm A</div>
                    </div>
                    {user?.roleMeta.canUpdateThresholds && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingParam(cfg);
                          setParamForm({
                            minValue: cfg.minValue !== null ? String(cfg.minValue) : '',
                            maxValue: cfg.maxValue !== null ? String(cfg.maxValue) : '',
                            thresholdDisplay: cfg.thresholdDisplay || '',
                            wqciWeight: String(cfg.wqciWeight ?? 1),
                            reason: '',
                          });
                        }}
                        title="Cập nhật ngưỡng quy chuẩn (ghi Audit Log)"
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Draft Threshold Modal */}
      {editingParam && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingParam(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              updateParamMut.mutate();
            }}
            className="bg-white rounded-xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Điều chỉnh ngưỡng quy chuẩn — {editingParam.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingParam(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ngưỡng dưới (Min)</label>
                <input
                  type="number"
                  step="any"
                  value={paramForm.minValue}
                  onChange={(e) => setParamForm((p) => ({ ...p, minValue: e.target.value }))}
                  placeholder="Để trống nếu không có"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ngưỡng trên (Max)</label>
                <input
                  type="number"
                  step="any"
                  value={paramForm.maxValue}
                  onChange={(e) => setParamForm((p) => ({ ...p, maxValue: e.target.value }))}
                  placeholder="Để trống nếu không có"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nhãn ngưỡng hiển thị</label>
                <input
                  required
                  value={paramForm.thresholdDisplay}
                  onChange={(e) => setParamForm((p) => ({ ...p, thresholdDisplay: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Trọng số WQCI</label>
                <select
                  value={paramForm.wqciWeight}
                  onChange={(e) => setParamForm((p) => ({ ...p, wqciWeight: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="1">×1 (Nhóm A khác)</option>
                  <option value="2">×2 (pH, Độ đục, Clo dư)</option>
                  <option value="3">×3 (Vi sinh)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Lý do / Văn bản căn cứ (bắt buộc ghi Audit Log)
              </label>
              <textarea
                required
                rows={2}
                value={paramForm.reason}
                onChange={(e) => setParamForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="VD: Điều chỉnh theo góp ý QCVN địa phương của Sở Y tế..."
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingParam(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={updateParamMut.isPending || !paramForm.reason.trim()}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold disabled:opacity-50"
              >
                {updateParamMut.isPending ? 'Đang lưu...' : 'Lưu ngưỡng & Ghi Audit Log'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

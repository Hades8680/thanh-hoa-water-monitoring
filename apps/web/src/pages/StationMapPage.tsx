import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Flag,
  FlaskConical,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  QAQC_LABELS,
  QaqcStatus,
  WORKFLOW_STATUS_LABELS,
  type IncidentWorkflowStatus,
} from '@water/shared';
import { apiClient, formatDateTime } from '../api/client';
import { QualityTrafficBadge, StationConnBadge, StatusBadge } from '../components/StatusBadge';
import { ThanhHoaMap } from '../components/ThanhHoaMap';
import { useAuth } from '../context/AuthContext';
import {
  INPUT_CHANNEL_LABELS,
  SAMPLE_TYPE_LABELS,
  getParameterLabel,
} from '../utils/labels';

export function StationMapPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    searchParams.get('stationId'),
  );
  const [showPlants, setShowPlants] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showStations, setShowStations] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('7d');
  const [subTab, setSubTab] = useState<'charts' | 'qaqc' | 'alerts' | 'lab'>('charts');
  const [showAllStations, setShowAllStations] = useState(false);
  const [qaqcVisibleCount, setQaqcVisibleCount] = useState(15);

  // QA/QC Flagging modal state (OPERATOR only)
  const [flaggingRec, setFlaggingRec] = useState<any | null>(null);
  const [flagStatus, setFlagStatus] = useState<QaqcStatus>(QaqcStatus.MANUAL_FLAGGED);
  const [flagReason, setFlagReason] = useState('');

  const { user } = useAuth();
  const detailRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: mapData, isLoading: mapLoading } = useQuery({
    queryKey: ['stations-map'],
    queryFn: async () => (await apiClient.get('/stations/map')).data,
  });

  useEffect(() => {
    if (!selectedStationId && mapData?.stations?.length > 0) {
      const redFirst =
        mapData.stations.find((s: any) => s.qualityStatus === 'RED') || mapData.stations[0];
      setSelectedStationId(redFirst.id);
    }
  }, [mapData, selectedStationId]);

  const { data: detail, isLoading: detailLoading } = useQuery({
    queryKey: ['station-detail', selectedStationId, range],
    enabled: Boolean(selectedStationId),
    queryFn: async () =>
      (await apiClient.get(`/stations/${selectedStationId}`, { params: { range } })).data,
  });

  const flagMutation = useMutation({
    mutationFn: async (vars: { id: string; qaqcStatus: QaqcStatus; reason: string }) =>
      (
        await apiClient.post(`/stations/measurements/${vars.id}/flag`, {
          qaqcStatus: vars.qaqcStatus,
          reason: vars.reason,
        })
      ).data,
    onSuccess: () => {
      setFlaggingRec(null);
      setFlagReason('');
      queryClient.invalidateQueries({ queryKey: ['station-detail', selectedStationId] });
      queryClient.invalidateQueries({ queryKey: ['stations-map'] });
    },
  });

  const filteredStations = (mapData?.stations ?? []).filter((s: any) =>
    statusFilter === 'ALL' ? true : s.qualityStatus === statusFilter,
  );

  const handleSelect = (id: string, scrollOnMobile = false) => {
    setSelectedStationId(id);
    setSearchParams({ stationId: id });
    if (scrollOnMobile && typeof window !== 'undefined' && window.innerWidth < 1280) {
      setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
  };

  const renderParamChart = (
    paramCode: 'PH' | 'TURBIDITY' | 'FREE_CHLORINE',
    title: string,
    unit: string,
    minLine?: number,
    maxLine?: number,
    color = '#0284c7',
  ) => {
    const rawSeries = detail?.series?.[paramCode] ?? [];
    const chartData = rawSeries.map((pt: any) => ({
      ...pt,
      timeLabel: new Date(pt.measuredAt).toLocaleString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
    }));

    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-bold text-slate-900">
            {title} <span className="text-slate-400 font-normal">({unit})</span>
          </div>
          <div className="text-[11px] text-slate-500">
            Ngưỡng quy chuẩn:{' '}
            <b className="text-slate-700">
              {minLine !== undefined && maxLine !== undefined
                ? `${minLine}–${maxLine}`
                : maxLine !== undefined
                  ? `≤ ${maxLine}`
                  : '—'}
            </b>
          </div>
        </div>
        {chartData.length === 0 ? (
          <div className="h-40 flex items-center justify-center text-xs text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-200">
            Không đủ dữ liệu quan trắc trong kỳ đã chọn
          </div>
        ) : (
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="timeLabel" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={28} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} domain={['auto', 'auto']} />
                <Tooltip
                  formatter={(v: any, _n: any, props: any) => [
                    `${v} ${unit} (${QAQC_LABELS[props.payload.qaqcStatus as QaqcStatus] || props.payload.qaqcStatus})`,
                    title,
                  ]}
                />
                {minLine !== undefined && (
                  <ReferenceLine y={minLine} stroke="#e11d48" strokeDasharray="4 4" />
                )}
                {maxLine !== undefined && (
                  <ReferenceLine y={maxLine} stroke="#e11d48" strokeDasharray="4 4" />
                )}
                <Line
                  type="monotone"
                  dataKey="rawValue"
                  stroke={color}
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-xs">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Bản đồ giám sát & chi tiết trạm quan trắc
          </h1>
          <p className="text-xs text-slate-500">
            Phân lớp nhà máy, vùng phục vụ, trạm IoT · Giá trị đo gốc bất biến, mọi gắn cờ QA/QC
            đều lưu lịch sử
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 sm:py-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showPlants}
                onChange={(e) => setShowPlants(e.target.checked)}
              />
              Nhà máy
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showZones}
                onChange={(e) => setShowZones(e.target.checked)}
              />
              Vùng phục vụ
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showStations}
                onChange={(e) => setShowStations(e.target.checked)}
              />
              Trạm
            </label>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto rounded-lg border border-slate-300 px-2.5 py-2 sm:py-1.5 text-xs bg-white font-medium"
          >
            <option value="ALL">Tất cả trạng thái ({mapData?.stations?.length ?? 0})</option>
            <option value="RED">Vượt ngưỡng / Đỏ</option>
            <option value="YELLOW">Cảnh báo / Vàng</option>
            <option value="GREEN">Đạt chuẩn / Xanh</option>
            <option value="NO_DATA">Không đủ dữ liệu</option>
          </select>
        </div>
      </div>

      {/* Main Split: Map + Station List on Left, Rich Detail on Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5">
        <div className="xl:col-span-5 space-y-4">
          <ThanhHoaMap
            stations={filteredStations}
            plants={mapData?.plants ?? []}
            serviceZones={mapData?.serviceZones ?? []}
            showPlants={showPlants}
            showZones={showZones}
            showStations={showStations}
            selectedStationId={selectedStationId}
            onSelectStation={(id) => handleSelect(id, true)}
            heightClass="h-[270px] sm:h-[380px]"
          />

          {/* Compact clickable station list */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-3.5 sm:px-4 py-2.5 border-b border-slate-100 text-xs font-bold text-slate-800 bg-slate-50 flex items-center justify-between gap-2">
              <span>Danh sách trạm trong phạm vi ({filteredStations.length})</span>
              {filteredStations.length > 6 && (
                <span className="text-[11px] font-medium text-slate-500">
                  {showAllStations ? filteredStations.length : 6}/{filteredStations.length}
                </span>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {mapLoading ? (
                <div className="p-6 text-center text-xs text-slate-400">Đang tải danh sách trạm...</div>
              ) : (
                (showAllStations ? filteredStations : filteredStations.slice(0, 6)).map((st: any) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleSelect(st.id, true)}
                    className={`w-full text-left px-3.5 sm:px-4 py-3 hover:bg-sky-50/50 active:bg-sky-100/60 transition flex items-center justify-between gap-2 ${
                      selectedStationId === st.id ? 'bg-sky-50 border-l-4 border-l-sky-600' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {st.code} · {st.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {st.utilityName} · {st.areaName}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <QualityTrafficBadge status={st.qualityStatus} />
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {st.wqci24h !== null ? `WQCI 24h: ${st.wqci24h}%` : 'Không đủ DL'}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
            {filteredStations.length > 6 && (
              <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllStations((prev) => !prev)}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-800"
                >
                  {showAllStations
                    ? 'Thu gọn danh sách trạm'
                    : `Xem thêm ${filteredStations.length - 6} trạm khác`}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Station Detail Panel */}
        <div ref={detailRef} className="scroll-mt-16 xl:col-span-7 space-y-4">
          {detailLoading || !detail ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center text-xs text-slate-500">
              Chọn một trạm trên bản đồ hoặc danh sách để xem chi tiết thông số, QA/QC và cảnh báo.
            </div>
          ) : (
            <>
              {/* Station Header Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 text-xs font-bold">
                        {detail.station.code}
                      </span>
                      <h2 className="text-base font-bold text-slate-900">{detail.station.name}</h2>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {detail.station.plant.utility.name} · {detail.station.plant.name} ·{' '}
                      {detail.station.area.name}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <StationConnBadge status={detail.station.status} />
                    <QualityTrafficBadge status={detail.wqci.status} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-400">WQCI kỳ chọn</div>
                    <div className="font-bold tabular-nums text-slate-900">
                      {detail.wqci.score !== null ? `${detail.wqci.score}%` : 'Không đủ dữ liệu'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Thời điểm đo gần nhất</div>
                    <div className="font-semibold tabular-nums text-slate-700">
                      {formatDateTime(detail.station.lastMeasuredAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Thời điểm nhận gần nhất</div>
                    <div className="font-semibold tabular-nums text-slate-700">
                      {formatDateTime(detail.station.lastReceivedAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">QA/QC loại trừ</div>
                    <div className="font-semibold tabular-nums text-amber-700">
                      {detail.wqci.excludedCount} bản ghi
                    </div>
                  </div>
                </div>

                {/* Sub-tabs + Range */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100">
                  <div className="flex gap-1 bg-slate-100 p-1 rounded-lg text-xs overflow-x-auto no-scrollbar max-w-full">
                    {[
                      { k: 'charts', label: 'Biểu đồ IoT' },
                      { k: 'qaqc', label: `QA/QC (${detail.recentRawRecords.length})` },
                      { k: 'alerts', label: `Cảnh báo (${detail.recentAlerts.length})` },
                      { k: 'lab', label: `Mẫu lab (${detail.recentLabSamples.length})` },
                    ].map((t) => (
                      <button
                        key={t.k}
                        onClick={() => setSubTab(t.k as any)}
                        className={`px-3 py-1.5 rounded-md font-semibold transition whitespace-nowrap shrink-0 ${
                          subTab === t.k ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 text-xs self-end sm:self-auto shrink-0">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {(['24h', '7d', '30d'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => setRange(r)}
                        className={`px-2.5 py-1.5 sm:py-1 rounded font-semibold ${
                          range === r
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Tab 1: 3 IoT Charts */}
              {subTab === 'charts' && (
                <div className="space-y-4">
                  {renderParamChart('PH', 'pH', '–', 6.0, 8.5, '#0284c7')}
                  {renderParamChart('TURBIDITY', 'Độ đục', 'NTU', undefined, 2.0, '#d97706')}
                  {renderParamChart('FREE_CHLORINE', 'Clo dư tự do', 'mg/L', 0.2, 1.0, '#059669')}
                </div>
              )}

              {/* Tab 2: Immutable Raw Measurements & QA/QC */}
              {subTab === 'qaqc' && (
                <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                      <ShieldCheck className="w-4 h-4 text-sky-600" />
                      Giá trị đo gốc (rawValue) bất biến — mọi thay đổi trạng thái QA/QC đều ghi
                      Audit Log
                    </div>
                  </div>
                  {/* Mobile QA/QC Cards (< md) */}
                  <div className="md:hidden divide-y divide-slate-100 text-xs">
                    {detail.recentRawRecords.slice(0, qaqcVisibleCount).map((rec: any) => (
                      <div key={rec.id} className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">
                              {getParameterLabel(rec.parameterCode)}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              Đo: {formatDateTime(rec.measuredAt)}
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div
                              className={`text-sm font-bold ${rec.isCompliant ? 'text-slate-900' : 'text-rose-600'}`}
                            >
                              {rec.rawValue} {rec.unit !== '–' ? rec.unit : ''}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Ngưỡng: {rec.appliedThresholdText}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <StatusBadge
                            tone={rec.qaqcStatus === 'VALID' ? 'GREEN' : 'YELLOW'}
                            label={QAQC_LABELS[rec.qaqcStatus as QaqcStatus] || rec.qaqcStatus}
                            size="xs"
                          />
                          {user?.roleMeta.canFlagQaqc ? (
                            <button
                              onClick={() => {
                                setFlaggingRec(rec);
                                setFlagStatus(rec.qaqcStatus);
                                setFlagReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 active:bg-amber-100"
                            >
                              <Flag className="w-3 h-3" /> Gắn cờ QA/QC
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">Chỉ ĐV vận hành</span>
                          )}
                        </div>
                        {rec.flagLogs?.length > 0 && (
                          <div className="text-[11px] text-slate-500 bg-slate-50 rounded px-2 py-1">
                            Lý do: {rec.flagLogs[0].reason} ({rec.flagLogs[0].flaggedBy?.fullName})
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Desktop QA/QC Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                        <tr>
                          <th className="py-2.5 px-3">Thời điểm đo / nhận</th>
                          <th className="py-2.5 px-3">Thông số</th>
                          <th className="py-2.5 px-3">Giá trị gốc</th>
                          <th className="py-2.5 px-3">Ngưỡng</th>
                          <th className="py-2.5 px-3">Trạng thái QA/QC</th>
                          <th className="py-2.5 px-3 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.recentRawRecords.slice(0, qaqcVisibleCount).map((rec: any) => (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 tabular-nums">
                              <div className="font-medium text-slate-800">
                                {formatDateTime(rec.measuredAt)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                Nhận: {formatDateTime(rec.receivedAt)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-semibold">
                              {getParameterLabel(rec.parameterCode)}
                            </td>
                            <td className="py-2.5 px-3 font-bold tabular-nums">
                              <span className={rec.isCompliant ? 'text-slate-900' : 'text-rose-600'}>
                                {rec.rawValue} {rec.unit !== '–' ? rec.unit : ''}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-500">{rec.appliedThresholdText}</td>
                            <td className="py-2.5 px-3">
                              <StatusBadge
                                tone={rec.qaqcStatus === 'VALID' ? 'GREEN' : 'YELLOW'}
                                label={QAQC_LABELS[rec.qaqcStatus as QaqcStatus] || rec.qaqcStatus}
                                size="xs"
                              />
                              {rec.flagLogs?.length > 0 && (
                                <div className="text-[10px] text-slate-500 mt-1">
                                  Lý do: {rec.flagLogs[0].reason} ({rec.flagLogs[0].flaggedBy?.fullName})
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {user?.roleMeta.canFlagQaqc ? (
                                <button
                                  onClick={() => {
                                    setFlaggingRec(rec);
                                    setFlagStatus(rec.qaqcStatus);
                                    setFlagReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                >
                                  <Flag className="w-3 h-3" /> Gắn cờ
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">Chỉ ĐV vận hành</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {detail.recentRawRecords.length > 15 && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 flex items-center justify-center gap-4 text-xs">
                      {qaqcVisibleCount < detail.recentRawRecords.length && (
                        <button
                          type="button"
                          onClick={() => setQaqcVisibleCount((c) => c + 15)}
                          className="font-semibold text-sky-700 hover:text-sky-800"
                        >
                          Xem thêm ({detail.recentRawRecords.length - qaqcVisibleCount} bản ghi)
                        </button>
                      )}
                      {qaqcVisibleCount > 15 && (
                        <button
                          type="button"
                          onClick={() => setQaqcVisibleCount(15)}
                          className="font-semibold text-slate-500 hover:text-slate-700"
                        >
                          Thu gọn
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: 10 Recent Alerts */}
              {subTab === 'alerts' && (
                <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
                  {detail.recentAlerts.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Không có cảnh báo/sự cố nào tại trạm này.
                    </div>
                  ) : (
                    detail.recentAlerts.map((inc: any) => (
                      <button
                        key={inc.id}
                        onClick={() => navigate(`/incidents?id=${inc.id}`)}
                        className="w-full text-left p-4 hover:bg-slate-50 flex items-start justify-between gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            <span className="text-xs font-bold text-slate-900">{inc.code}</span>
                            <StatusBadge
                              tone={inc.severity === 'RED' ? 'RED' : 'YELLOW'}
                              label={inc.severity === 'RED' ? 'Mức Đỏ' : 'Mức Vàng'}
                              size="xs"
                            />
                            <StatusBadge
                              tone="NEUTRAL"
                              label={WORKFLOW_STATUS_LABELS[inc.workflowStatus as IncidentWorkflowStatus]}
                              size="xs"
                              icon="none"
                            />
                          </div>
                          <div className="text-xs text-slate-700">{inc.triggerSummary}</div>
                          <div className="text-[11px] text-slate-400 mt-1">
                            {formatDateTime(inc.createdAt)}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-sky-600 shrink-0">
                          Xem sự cố
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {/* Tab 4: 10 Recent Lab Samples */}
              {subTab === 'lab' && (
                <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
                  {detail.recentLabSamples.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Chưa có kết quả xét nghiệm lab gắn với trạm/nhà máy này.
                    </div>
                  ) : (
                    detail.recentLabSamples.map((ls: any) => (
                      <div key={ls.id} className="p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <FlaskConical className="w-4 h-4 text-sky-600" />
                            <span className="font-bold text-slate-900">{ls.sampleCode}</span>
                            <StatusBadge
                              tone={ls.overallCompliant ? 'GREEN' : 'RED'}
                              label={ls.overallCompliant ? 'Đạt 100% chỉ tiêu' : 'Không đạt chuẩn'}
                              size="xs"
                            />
                          </div>
                          <span className="text-[11px] text-slate-400">
                            Lấy mẫu: {formatDateTime(ls.sampledAt)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Đơn vị xét nghiệm: <b>{ls.labUnit}</b> · Loại:{' '}
                          <b>{SAMPLE_TYPE_LABELS[ls.sampleType] || ls.sampleType}</b> · Kênh:{' '}
                          {INPUT_CHANNEL_LABELS[ls.inputChannel] || ls.inputChannel}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ls.results.map((r: any) => (
                            <span
                              key={r.id}
                              className={`px-2 py-0.5 rounded border text-[11px] tabular-nums ${
                                r.isCompliant
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-rose-50 border-rose-300 text-rose-800 font-bold'
                              }`}
                            >
                              {getParameterLabel(r.parameterCode)}: {r.textValue ?? r.value}{' '}
                              {r.unit !== '–' ? r.unit : ''} ({r.appliedThresholdText})
                            </span>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* QA/QC Flag Modal */}
      {flaggingRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Gắn cờ QA/QC cho bản ghi đo gốc (không thay đổi giá trị đo)
            </h3>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div>
                Thông số: <b>{getParameterLabel(flaggingRec.parameterCode)}</b> · Giá trị gốc:{' '}
                <b>
                  {flaggingRec.rawValue} {flaggingRec.unit}
                </b>
              </div>
              <div>Thời điểm đo: {formatDateTime(flaggingRec.measuredAt)}</div>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Trạng thái QA/QC mới
                </label>
                <select
                  value={flagStatus}
                  onChange={(e) => setFlagStatus(e.target.value as QaqcStatus)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {Object.entries(QAQC_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Lý do gắn cờ (ghi vào lịch sử & Audit Log)
                </label>
                <textarea
                  rows={3}
                  required
                  value={flagReason}
                  onChange={(e) => setFlagReason(e.target.value)}
                  placeholder="Ví dụ: Đang súc rửa buồng đo / xác nhận lỗi cảm biến..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setFlaggingRec(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                disabled={!flagReason.trim() || flagMutation.isPending}
                onClick={() =>
                  flagMutation.mutate({
                    id: flaggingRec.id,
                    qaqcStatus: flagStatus,
                    reason: flagReason.trim(),
                  })
                }
                className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 disabled:opacity-50"
              >
                {flagMutation.isPending ? 'Đang lưu...' : 'Xác nhận gắn cờ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpDown,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { apiClient, formatDateTime, formatNumber, formatShortDate } from '../api/client';
import { QualityTrafficBadge, StatusBadge } from '../components/StatusBadge';

const OBLIGATION_LABELS: Record<string, string> = {
  INTERNAL_GROUP_A: 'Nội kiểm nhóm A (≥1 lần/tháng)',
  INTERNAL_GROUP_B: 'Nội kiểm nhóm B (≥1 lần/6 tháng)',
  PUBLIC_DISCLOSURE: 'Công khai kết quả (≤3 ngày làm việc)',
  QUARTERLY_REPORT: 'Báo cáo quý (≤5 ngày sau quý)',
};

export function UtilityRankingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [period, setPeriod] = useState<'30d' | '7d' | 'quarter'>('30d');
  const [search, setSearch] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('selected'));
  const detailRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  const handleSelectUtility = (id: string) => {
    setSelectedId(id);
    setSearchParams({ selected: id });
    setTimeout(() => {
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  useEffect(() => {
    const paramId = searchParams.get('selected');
    if (paramId) setSelectedId(paramId);
  }, [searchParams]);

  const { data, isLoading } = useQuery({
    queryKey: ['utilities-ranking', period],
    queryFn: async () => (await apiClient.get('/utilities/ranking', { params: { period } })).data,
  });

  const { data: detail, isLoading: detailLoading } = useQuery({
    queryKey: ['utility-detail', selectedId, period],
    enabled: Boolean(selectedId),
    queryFn: async () =>
      (await apiClient.get(`/utilities/${selectedId}`, { params: { period } })).data,
  });

  const items = (data?.items ?? [])
    .filter((u: any) =>
      search.trim()
        ? u.name.toLowerCase().includes(search.toLowerCase()) ||
          u.areaName.toLowerCase().includes(search.toLowerCase())
        : true,
    )
    .sort((a: any, b: any) => (sortAsc ? a.score - b.score : b.score - a.score));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-xs">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Xếp hạng & theo dõi tuân thủ đơn vị cấp nước
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {data?.formulaNote ||
              'Công thức tính điểm tổng hợp (0–100): 50% WQCI + 20% Thời gian xử lý (MTTR) + 20% Tuân thủ nghĩa vụ + 10% Đối chiếu dữ liệu'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full md:w-auto">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm đơn vị / địa bàn..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-52 rounded-lg border border-slate-300 pl-8 pr-3 py-2 sm:py-1.5 text-xs focus:border-sky-500 focus:outline-none"
            />
          </div>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as any)}
            className="w-full sm:w-auto rounded-lg border border-slate-300 px-3 py-2 sm:py-1.5 text-xs font-medium bg-white"
          >
            <option value="7d">7 ngày gần nhất</option>
            <option value="30d">30 ngày gần nhất</option>
            <option value="quarter">Quý (90 ngày)</option>
          </select>
        </div>
      </div>

      {/* Mobile Ranking Cards (< md) */}
      <div className="md:hidden space-y-2.5">
        <div className="flex items-center justify-between px-1 text-xs text-slate-500">
          <span>{items.length} đơn vị cấp nước</span>
          <button
            type="button"
            onClick={() => setSortAsc(!sortAsc)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-sky-600" />
            {sortAsc ? 'Điểm thấp → cao' : 'Điểm cao → thấp'}
          </button>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
            Đang tính toán bảng xếp hạng...
          </div>
        ) : (
          items.map((u: any) => (
            <button
              key={u.id}
              type="button"
              onClick={() => handleSelectUtility(u.id)}
              className={`w-full text-left rounded-xl border bg-white p-3.5 shadow-xs transition active:scale-[0.99] space-y-2.5 ${
                selectedId === u.id ? 'border-sky-400 ring-1 ring-sky-300 bg-sky-50/30' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold tabular-nums text-slate-700">
                    #{u.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 leading-snug">{u.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {u.areaName} · {u.plantCount} NM · {u.stationCount} trạm
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-base font-bold tabular-nums text-slate-900">
                    {u.score}
                    <span className="text-[11px] font-normal text-slate-400">/100</span>
                  </div>
                  <div className="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden mt-1 ml-auto">
                    <div
                      className={`h-full rounded-full ${
                        u.score >= 90 ? 'bg-emerald-500' : u.score >= 80 ? 'bg-amber-500' : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.min(100, u.score)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                <div className="flex items-center justify-between gap-1 bg-slate-50 rounded-lg px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-500">WQCI</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    {u.wqci !== null ? `${u.wqci}%` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 bg-slate-50 rounded-lg px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-500">Sự cố mở</span>
                  <span
                    className={`font-bold tabular-nums ${
                      u.openIncidentsCount > 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {u.openIncidentsCount} mở
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 bg-slate-50 rounded-lg px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-500">Nghĩa vụ</span>
                  <span className="font-bold tabular-nums text-slate-900">{u.k7Percent}%</span>
                </div>
                <div className="flex items-center justify-between gap-1 bg-slate-50 rounded-lg px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-500">Đối chiếu</span>
                  <span
                    className={`font-bold text-[11px] ${
                      u.k8WarningPairs > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {u.k8ComparedPairs > 0
                      ? u.k8WarningPairs > 0
                        ? `${u.k8DiscrepancyRate}% lệch`
                        : 'Khớp 100%'
                      : 'Chưa ĐC'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <QualityTrafficBadge status={u.wqciStatus} />
                <span className="text-xs font-semibold text-sky-600">Xem hồ sơ chi tiết →</span>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Desktop Ranking Table (>= md) */}
      <div className="hidden md:block rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <th className="py-3 px-4 w-14">Hạng</th>
                <th className="py-3 px-4">Đơn vị cấp nước</th>
                <th className="py-3 px-4">
                  <button
                    onClick={() => setSortAsc(!sortAsc)}
                    className="inline-flex items-center gap-1 hover:text-sky-700"
                  >
                    Điểm (0–100) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">Chỉ số WQCI</th>
                <th className="py-3 px-4">Sự cố mở</th>
                <th className="py-3 px-4">Thời gian xử lý</th>
                <th className="py-3 px-4">Tuân thủ nghĩa vụ</th>
                <th className="py-3 px-4">Độ lệch dữ liệu</th>
                <th className="py-3 px-4 text-right">Hồ sơ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Đang tính toán bảng xếp hạng...
                  </td>
                </tr>
              ) : (
                items.map((u: any) => (
                  <tr
                    key={u.id}
                    onClick={() => {
                      setSelectedId(u.id);
                      setSearchParams({ selected: u.id });
                    }}
                    className={`cursor-pointer hover:bg-sky-50/50 transition ${
                      selectedId === u.id ? 'bg-sky-50/70' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 font-bold tabular-nums text-slate-700">#{u.rank}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900">{u.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {u.areaName} · {u.plantCount} nhà máy · {u.stationCount} trạm ·{' '}
                        {formatNumber(u.estimatedPopulation)} dân (Ước tính)
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm tabular-nums text-slate-900">
                          {u.score}
                        </span>
                        <div className="w-16 h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              u.score >= 90
                                ? 'bg-emerald-500'
                                : u.score >= 80
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, u.score)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold tabular-nums">
                        {u.wqci !== null ? `${u.wqci}%` : 'Không đủ DL'}
                      </div>
                      <div className="mt-0.5">
                        <QualityTrafficBadge status={u.wqciStatus} />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      <span
                        className={`font-bold ${
                          u.openIncidentsCount > 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {u.openIncidentsCount} mở
                      </span>
                      <div className="text-[11px] text-slate-400">
                        {u.totalIncidents90d} / 90 ngày
                      </div>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      {u.mttrHours !== null ? (
                        <StatusBadge
                          tone={u.mttrStatus}
                          label={`${u.mttrHours} giờ`}
                          size="xs"
                          icon="clock"
                        />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold tabular-nums">{u.k7Percent}%</div>
                      <div className="flex gap-1 mt-1">
                        {u.obligations.map((ob: any) => (
                          <span
                            key={ob.id}
                            title={`${OBLIGATION_LABELS[ob.type] || ob.type}: ${ob.status}`}
                            className={`px-1 py-0.5 rounded text-[9px] font-bold ${
                              ob.status === 'COMPLIANT'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {ob.type === 'INTERNAL_GROUP_A'
                              ? 'A'
                              : ob.type === 'INTERNAL_GROUP_B'
                                ? 'B'
                                : ob.type === 'PUBLIC_DISCLOSURE'
                                  ? 'CK'
                                  : 'BC'}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      {u.k8ComparedPairs > 0 ? (
                        <StatusBadge
                          tone={u.k8WarningPairs > 0 ? 'YELLOW' : 'GREEN'}
                          label={
                            u.k8WarningPairs > 0
                              ? `${u.k8DiscrepancyRate}% lệch (${u.k8WarningPairs})`
                              : 'Khớp 100%'
                          }
                          size="xs"
                        />
                      ) : (
                        <span className="text-slate-400">Chưa đối chiếu</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <span className="text-sky-600 font-semibold hover:underline">Chi tiết</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Utility Detail Drawer / Panel */}
      {selectedId && (
        <div
          ref={detailRef}
          className="scroll-mt-16 rounded-xl border border-sky-200 bg-white shadow-md p-4 sm:p-5 space-y-5"
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-sky-50 text-sky-700 border border-sky-100">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {detail?.name || 'Đang tải hồ sơ đơn vị...'}
                </h2>
                {detail && (
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-4 gap-y-1">
                    <span>Giấy phép: <b>{detail.licenseNumber}</b></span>
                    <span>Địa bàn: <b>{detail.area?.name}</b></span>
                    <span>Điện thoại: <b>{detail.contactPhone}</b></span>
                  </div>
                )}
              </div>
            </div>
            <button
              onClick={() => {
                setSelectedId(null);
                setSearchParams({});
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {detailLoading || !detail ? (
            <div className="py-8 text-center text-xs text-slate-400">Đang tải hồ sơ chi tiết...</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Score breakdown + 6-month trend */}
              <div className="lg:col-span-6 space-y-4">
                {detail.metrics && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">WQCI (50%)</div>
                      <div className="text-base font-bold tabular-nums text-slate-900 mt-0.5">
                        {detail.metrics.scoreBreakdown.k1Component}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">MTTR (20%)</div>
                      <div className="text-base font-bold tabular-nums text-slate-900 mt-0.5">
                        {detail.metrics.scoreBreakdown.k4Score}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">Nghĩa vụ (20%)</div>
                      <div className="text-base font-bold tabular-nums text-slate-900 mt-0.5">
                        {detail.metrics.scoreBreakdown.k7Score}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">Đối chiếu (10%)</div>
                      <div className="text-base font-bold tabular-nums text-slate-900 mt-0.5">
                        {detail.metrics.scoreBreakdown.k8Score}
                      </div>
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="text-xs font-bold text-slate-800 mb-3">
                    Biểu đồ xu hướng điểm xếp hạng & WQCI 6 tháng
                  </div>
                  <div className="h-[190px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={detail.metrics?.trend6Months || []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis domain={[50, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="score"
                          name="Điểm xếp hạng"
                          stroke="#0284c7"
                          strokeWidth={2.2}
                        />
                        <Line
                          type="monotone"
                          dataKey="wqci"
                          name="WQCI (%)"
                          stroke="#10b981"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Plants & Stations */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="text-xs font-bold text-slate-800 mb-2">
                    Nhà máy & Trạm quan trắc trực thuộc
                  </div>
                  <div className="space-y-2">
                    {detail.plants.map((p: any) => (
                      <div key={p.id} className="rounded-lg bg-slate-50 p-3 text-xs">
                        <div className="font-semibold text-slate-900">
                          {p.name} — Công suất {formatNumber(p.capacityM3Day)} m³/ngày
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {p.stations.map((s: any) => (
                            <button
                              key={s.id}
                              onClick={() => navigate(`/stations?stationId=${s.id}`)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-sky-700 hover:border-sky-400"
                            >
                              {s.code} · {s.name}
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* K7 Obligations + Recent Incidents */}
              <div className="lg:col-span-6 space-y-4">
                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="text-xs font-bold text-slate-800 mb-2.5 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-sky-600" />
                    Theo dõi từng nghĩa vụ tuân thủ định kỳ
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {detail.obligations.map((ob: any) => (
                      <div key={ob.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-800">
                            {OBLIGATION_LABELS[ob.type] || ob.type}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Kỳ {ob.period} · Hạn: {formatShortDate(ob.dueDate)}
                            {ob.submittedAt && ` · Đã nộp: ${formatShortDate(ob.submittedAt)}`}
                          </div>
                        </div>
                        <StatusBadge
                          tone={ob.status === 'COMPLIANT' ? 'GREEN' : ob.status === 'OVERDUE' ? 'RED' : 'YELLOW'}
                          label={
                            ob.status === 'COMPLIANT'
                              ? 'Đạt hạn'
                              : ob.status === 'OVERDUE'
                                ? 'Quá hạn'
                                : 'Chờ nộp'
                          }
                          size="xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="text-xs font-bold text-slate-800 mb-2.5 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-rose-600" />
                    Sự cố gần đây ({detail.incidents.length})
                  </div>
                  {detail.incidents.length === 0 ? (
                    <div className="text-xs text-slate-400 py-3">Không có sự cố ghi nhận.</div>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
                      {detail.incidents.map((inc: any) => (
                        <button
                          key={inc.id}
                          onClick={() => navigate(`/incidents?id=${inc.id}`)}
                          className="w-full text-left py-2.5 px-1.5 rounded-lg hover:bg-slate-50 flex items-start justify-between gap-3"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-slate-900">{inc.code}</div>
                            <p className="text-slate-600 leading-snug mt-0.5 line-clamp-2">
                              {inc.triggerSummary}
                            </p>
                            <div className="text-[11px] text-slate-400 mt-1">
                              {formatDateTime(inc.createdAt)}
                            </div>
                          </div>
                          <div className="shrink-0 pt-0.5">
                            <StatusBadge
                              tone={inc.workflowStatus === 'CLOSED' ? 'GREEN' : inc.severity === 'RED' ? 'RED' : 'YELLOW'}
                              label={
                                inc.workflowStatus === 'CLOSED'
                                  ? 'Đã đóng'
                                  : inc.severity === 'RED'
                                    ? 'Mức Đỏ'
                                    : 'Mức Vàng'
                              }
                              size="xs"
                            />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

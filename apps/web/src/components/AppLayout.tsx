import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  Cpu,
  Droplets,
  FileSpreadsheet,
  Info,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  RefreshCw,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import type { ScreenCode } from '@water/shared';
import clsx from 'clsx';
import { API_BASE } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface NavItem {
  code: ScreenCode;
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

type NotifTone = 'DANGER' | 'WARNING' | 'SUCCESS' | 'INFO';

interface LiveNotification {
  id: string;
  title: string;
  message: string;
  tone: NotifTone;
  href?: string;
  at: string;
  read: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { code: 'M1', label: 'Tổng quan toàn tỉnh', to: '/', icon: LayoutDashboard },
  { code: 'M2', label: 'Xếp hạng đơn vị', to: '/utilities', icon: Award },
  { code: 'M3', label: 'Bản đồ & Chi tiết trạm', to: '/stations', icon: MapPin },
  { code: 'M4', label: 'Thiết bị & Vận hành', to: '/devices', icon: Cpu },
  { code: 'M5', label: 'Sự cố & Xử lý', to: '/incidents', icon: AlertTriangle },
  { code: 'M6', label: 'Báo cáo & Ngoại kiểm', to: '/reports', icon: FileSpreadsheet },
];

function formatNotifTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getToneStyles(tone: NotifTone) {
  switch (tone) {
    case 'DANGER':
      return {
        border: 'border-l-rose-500',
        iconBg: 'bg-rose-50 text-rose-600',
        tag: 'bg-rose-50 text-rose-700',
        Icon: AlertTriangle,
      };
    case 'WARNING':
      return {
        border: 'border-l-amber-500',
        iconBg: 'bg-amber-50 text-amber-600',
        tag: 'bg-amber-50 text-amber-700',
        Icon: BellRing,
      };
    case 'SUCCESS':
      return {
        border: 'border-l-emerald-500',
        iconBg: 'bg-emerald-50 text-emerald-600',
        tag: 'bg-emerald-50 text-emerald-700',
        Icon: CheckCircle2,
      };
    default:
      return {
        border: 'border-l-sky-500',
        iconBg: 'bg-sky-50 text-sky-600',
        tag: 'bg-sky-50 text-sky-700',
        Icon: Info,
      };
  }
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout, canAccessScreen } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [notifications, setNotifications] = useState<LiveNotification[]>([]);
  const [activeToasts, setActiveToasts] = useState<LiveNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const rightControlsRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  // Close notification dropdown on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (rightControlsRef.current && !rightControlsRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [notifOpen]);

  // Real-time Server-Sent Events subscription so multi-user sessions stay in sync & notify instantaneously
  useEffect(() => {
    if (!user?.id) return;
    const token = localStorage.getItem('water_access_token');
    if (!token) return;

    setNotifications([]);
    setActiveToasts([]);

    const url = `${API_BASE.replace(/\/$/, '')}/realtime/events?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

    es.onopen = () => setRealtimeLive(true);
    es.onerror = () => setRealtimeLive(false);
    es.onmessage = (evt) => {
      let payload: any = null;
      try {
        payload = JSON.parse(evt.data);
      } catch {
        payload = null;
      }
      if (payload?.type === 'PING') return;

      // Refresh visible queries immediately
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        queryClient.invalidateQueries({ refetchType: 'active' });
      }, 120);

      // Show live popup notification for events triggered by other users or automated system checks
      const isFromSelf = Boolean(payload?.actorId && payload.actorId === user.id);
      if (payload && !payload.silent && payload.title && !isFromSelf) {
        const item: LiveNotification = {
          id: payload.id || `n-${Date.now()}`,
          title: payload.title,
          message: payload.message || '',
          tone: (payload.tone as NotifTone) || 'INFO',
          href: payload.href,
          at: payload.at || new Date().toISOString(),
          read: false,
        };

        setNotifications((prev) => [item, ...prev.filter((p) => p.id !== item.id)].slice(0, 25));
        setActiveToasts((prev) => [item, ...prev.filter((p) => p.id !== item.id)].slice(0, 3));

        const t = setTimeout(() => {
          setActiveToasts((prev) => prev.filter((x) => x.id !== item.id));
          toastTimers.delete(item.id);
        }, 8500);
        toastTimers.set(item.id, t);
      }
    };

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      toastTimers.forEach((t) => clearTimeout(t));
      toastTimers.clear();
      es.close();
      setRealtimeLive(false);
    };
  }, [user?.id, queryClient]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries();
    } finally {
      setTimeout(() => setRefreshing(false), 450);
    }
  };

  const openNotificationTarget = (item: LiveNotification) => {
    setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    setActiveToasts((prev) => prev.filter((n) => n.id !== item.id));
    setNotifOpen(false);
    if (item.href) {
      navigate(item.href);
    }
  };

  const dismissToast = (id: string) => {
    setActiveToasts((prev) => prev.filter((n) => n.id !== id));
  };

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  if (!user) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  const visibleNavs = NAV_ITEMS.filter((n) => canAccessScreen(n.code)).map((n) => {
    if (n.code !== 'M1') return n;
    if (user.role === 'UTILITY') return { ...n, label: 'Tổng quan đơn vị' };
    if (user.role === 'AREA_OFFICER') return { ...n, label: 'Tổng quan địa bàn' };
    return n;
  });

  return (
    <div className="flex min-h-screen lg:h-screen lg:overflow-hidden bg-slate-100 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[272px] lg:shrink-0 lg:flex-col bg-[#0b2239] text-slate-100 border-r border-slate-800 z-40">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/30">
            <Droplets className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-white leading-snug">
              Nước sạch Thanh Hóa
            </div>
            <div className="text-[11px] text-sky-300/90">Hệ thống Giám sát & Điều hành</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
          <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Phân hệ giám sát
          </div>
          {visibleNavs.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.code}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs">
          <div className="rounded-lg bg-white/5 p-3 border border-white/10">
            <div className="font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-sky-300 text-[11px] truncate">{user.roleMeta.shortLabel}</div>
            <div className="mt-1 text-[11px] text-slate-400 leading-snug">
              {user.utilityName
                ? `Phạm vi: ${user.utilityName}`
                : user.areaName
                  ? `Địa bàn: ${user.areaName}`
                  : 'Phạm vi: Toàn tỉnh Thanh Hóa'}
            </div>
          </div>
          <button
            onClick={logout}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <LogOut className="h-3.5 w-3.5" /> Đăng xuất
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative flex w-72 flex-col bg-[#0b2239] text-white z-10 p-4">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Droplets className="h-5 w-5 text-sky-400" />
                Nước sạch Thanh Hóa
              </div>
              <button onClick={() => setMobileOpen(false)} className="p-1 text-slate-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 flex-1 space-y-1">
              {visibleNavs.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.code}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium',
                        isActive ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-white/10',
                      )
                    }
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
            <button
              onClick={logout}
              className="mt-4 flex items-center justify-center gap-2 rounded-lg border border-white/15 py-2 text-xs text-slate-300"
            >
              <LogOut className="h-4 w-4" /> Đăng xuất
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0 overflow-x-hidden overscroll-none lg:h-screen lg:overflow-y-auto">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur sm:px-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden"
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <span
                  title={
                    realtimeLive
                      ? 'Đã kết nối đồng bộ thời gian thực (SSE)'
                      : 'Đang đồng bộ định kỳ tự động'
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  {realtimeLive ? 'Đồng bộ trực tuyến' : 'Giám sát trực tuyến'}
                </span>
                <span className="hidden md:inline text-xs text-slate-500 truncate">
                  {user.roleMeta.scopeDescription}
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls: Refresh + Notification Bell + Account Info + Anchored Popups */}
          <div ref={rightControlsRef} className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Làm mới toàn bộ số liệu trên phân hệ hiện tại"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-sky-600 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              title="Thông báo sự kiện thời gian thực"
              className={clsx(
                'relative inline-flex items-center justify-center rounded-lg border p-2 transition',
                notifOpen
                  ? 'border-sky-400 bg-sky-50 text-sky-700'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600',
              )}
              aria-label="Thông báo sự kiện"
            >
              {unreadCount > 0 ? (
                <BellRing className="h-4 w-4 text-sky-600" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
              <UserCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
              <div className="leading-tight">
                <div className="text-xs font-semibold text-slate-900">{user.fullName}</div>
                <div className="text-[10px] text-slate-500">{user.roleMeta.shortLabel}</div>
              </div>
            </div>

            {/* Notification History Dropdown (Anchored right under Name & Role pill) */}
            {notifOpen && (
              <div className="animate-notif-pop absolute top-full right-0 mt-2.5 w-[330px] sm:w-[390px] rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <Bell className="w-3.5 h-3.5 text-sky-600" />
                    <span className="text-xs font-bold text-slate-800">
                      Thông báo sự kiện ({notifications.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-sky-600 hover:text-sky-700 font-semibold"
                      >
                        <CheckCheck className="w-3.5 h-3.5" /> Đã đọc
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNotifications([]);
                          setActiveToasts([]);
                        }}
                        className="inline-flex items-center gap-0.5 text-slate-400 hover:text-rose-600"
                        title="Xóa danh sách thông báo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-slate-400">
                      Chưa có thông báo mới trong phiên làm việc này. Khi có sự cố, giao việc hoặc
                      cập nhật dữ liệu mới, thông báo sẽ hiện ngay tại đây.
                    </div>
                  ) : (
                    notifications.map((item) => {
                      const style = getToneStyles(item.tone);
                      const ToneIcon = style.Icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openNotificationTarget(item)}
                          className={clsx(
                            'w-full text-left px-3.5 py-3 hover:bg-slate-50 transition flex items-start gap-2.5',
                            !item.read && 'bg-sky-50/40',
                          )}
                        >
                          <div className={clsx('p-1.5 rounded-lg shrink-0 mt-0.5', style.iconBg)}>
                            <ToneIcon className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {item.title}
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                                {formatNotifTime(item.at)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 mt-0.5 leading-snug line-clamp-2">
                              {item.message}
                            </p>
                          </div>
                          {!item.read && (
                            <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0 mt-1.5" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Live Popup Toast Card(s) (Auto-pops right under Name & Role pill on new event) */}
            {!notifOpen && activeToasts.length > 0 && (
              <div className="absolute top-full right-0 mt-2.5 w-[330px] sm:w-[390px] space-y-2 z-50 pointer-events-none">
                {activeToasts.map((item) => {
                  const style = getToneStyles(item.tone);
                  const ToneIcon = style.Icon;
                  return (
                    <div
                      key={item.id}
                      className={clsx(
                        'animate-notif-pop pointer-events-auto rounded-xl border border-slate-200 border-l-4 bg-white shadow-lg ring-1 ring-slate-900/5 overflow-hidden',
                        style.border,
                      )}
                    >
                      <div className="p-3 flex items-start gap-2.5">
                        <div className={clsx('p-1.5 rounded-lg shrink-0 mt-0.5', style.iconBg)}>
                          <ToneIcon className="w-4 h-4" />
                        </div>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => openNotificationTarget(item)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') openNotificationTarget(item);
                          }}
                          className="min-w-0 flex-1 cursor-pointer group"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={clsx(
                                'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold',
                                style.tag,
                              )}
                            >
                              Sự kiện mới
                            </span>
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              {formatNotifTime(item.at)}
                            </span>
                          </div>
                          <div className="text-xs font-bold text-slate-900 mt-1 group-hover:text-sky-700 transition">
                            {item.title}
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug line-clamp-2">
                            {item.message}
                          </p>
                          {item.href && (
                            <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 group-hover:text-sky-700">
                              Xem chi tiết <ArrowRight className="w-3 h-3" />
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => dismissToast(item.id)}
                          aria-label="Đóng thông báo"
                          className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </header>

        <main key={user.id} className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}

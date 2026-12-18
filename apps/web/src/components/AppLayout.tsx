import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Award,
  Cpu,
  Droplets,
  FileSpreadsheet,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MapPin,
  Menu,
  RefreshCw,
  UserCircle2,
  X,
} from 'lucide-react';
import type { ScreenCode } from '@water/shared';
import clsx from 'clsx';
import { useAuth } from '../context/AuthContext';

interface NavItem {
  code: ScreenCode;
  label: string;
  mobileLabel: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { code: 'M1', label: 'Tổng quan toàn tỉnh', mobileLabel: 'Tổng quan', to: '/', icon: LayoutDashboard },
  { code: 'M2', label: 'Xếp hạng đơn vị', mobileLabel: 'Xếp hạng', to: '/utilities', icon: Award },
  { code: 'M3', label: 'Bản đồ & Chi tiết trạm', mobileLabel: 'Bản đồ', to: '/stations', icon: MapPin },
  { code: 'M4', label: 'Thiết bị & Vận hành', mobileLabel: 'Thiết bị', to: '/devices', icon: Cpu },
  { code: 'M5', label: 'Sự cố & Xử lý', mobileLabel: 'Sự cố', to: '/incidents', icon: AlertTriangle },
  { code: 'M6', label: 'Báo cáo & Ngoại kiểm', mobileLabel: 'Báo cáo', to: '/reports', icon: FileSpreadsheet },
];

const BOTTOM_PRIORITY: ScreenCode[] = ['M1', 'M3', 'M5', 'M6', 'M4', 'M2'];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout, canAccessScreen } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (user) {
      document.title = `${user.roleMeta.shortLabel} · Nước sạch Thanh Hóa`;
    }
  }, [user]);

  // Lock background scroll & support Escape while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);

  // Close drawer automatically on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries();
    } finally {
      setTimeout(() => setRefreshing(false), 450);
    }
  };

  if (!user) return null;

  const visibleNavs = NAV_ITEMS.filter((n) => canAccessScreen(n.code)).map((n) => {
    if (n.code !== 'M1') return n;
    if (user.role === 'UTILITY') return { ...n, label: 'Tổng quan đơn vị' };
    if (user.role === 'AREA_OFFICER') return { ...n, label: 'Tổng quan địa bàn' };
    return n;
  });

  // Choose up to 4 primary items for the mobile bottom bar (+ "Thêm" if > 4)
  const hasMoreDrawer = visibleNavs.length > 4;
  const bottomNavItems = hasMoreDrawer
    ? BOTTOM_PRIORITY.map((c) => visibleNavs.find((v) => v.code === c))
        .filter((v): v is NavItem => Boolean(v))
        .slice(0, 4)
    : visibleNavs;
  const hiddenInBottomPaths = visibleNavs
    .filter((v) => !bottomNavItems.some((b) => b.code === v.code))
    .map((v) => v.to);
  const isOverflowRouteActive = hiddenInBottomPaths.includes(location.pathname);

  const currentNav = visibleNavs.find((n) =>
    n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to),
  );

  return (
    <div className="flex min-h-dvh bg-slate-100 text-slate-900">
      {/* Desktop Sidebar — sticky full-height so native page scrolling works smoothly everywhere */}
      <aside className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen lg:w-[272px] lg:shrink-0 lg:flex-col bg-[#0b2239] text-slate-100 border-r border-slate-800 z-40">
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

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="animate-slide-in-left relative flex w-[82vw] max-w-[300px] h-full flex-col bg-[#0b2239] text-white z-10 p-4 shadow-2xl pb-safe">
            <div className="flex items-center justify-between pb-3.5 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/30">
                  <Droplets className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-bold text-sm leading-tight">Nước sạch Thanh Hóa</div>
                  <div className="text-[10px] text-sky-300/90">Giám sát & Điều hành</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Đóng menu"
                className="p-2 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="mt-3 flex-1 space-y-1 overflow-y-auto">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Phân hệ giám sát
              </div>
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
                        'flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'text-slate-200 hover:bg-white/10 active:bg-white/15',
                      )
                    }
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>

            {/* User Account Card inside Mobile Drawer */}
            <div className="mt-3 pt-3 border-t border-white/10 space-y-2.5 text-xs">
              <div className="rounded-xl bg-white/5 p-3 border border-white/10">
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
                type="button"
                onClick={logout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 active:bg-white/15 transition"
              >
                <LogOut className="h-4 w-4" /> Đăng xuất tài khoản
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0 overflow-x-clip">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-6 sm:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 active:bg-slate-100 lg:hidden shrink-0"
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Mobile compact title + live indicator */}
            <div className="min-w-0 lg:hidden">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <span className="text-sm font-bold text-slate-900 truncate">
                  {currentNav?.mobileLabel || 'Nước sạch Thanh Hóa'}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 truncate">{user.roleMeta.shortLabel}</div>
            </div>

            {/* Desktop status badge + scope */}
            <div className="hidden lg:flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200 shrink-0">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Giám sát trực tuyến
              </span>
              <span className="text-xs text-slate-500 truncate">
                {user.roleMeta.scopeDescription}
              </span>
            </div>
          </div>

          {/* Right Controls: Refresh + Account Info */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Làm mới toàn bộ số liệu trên phân hệ hiện tại"
              aria-label="Làm mới dữ liệu"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 px-2.5 py-2 sm:py-1.5 text-xs font-semibold text-slate-700 transition disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 sm:h-3.5 sm:w-3.5 text-sky-600 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            {/* Mobile quick account button (opens drawer with user details & logout) */}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Thông tin tài khoản"
              className="sm:hidden inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-2 text-sky-700 active:bg-slate-100"
            >
              <UserCircle2 className="h-4 w-4" />
            </button>

            <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
              <UserCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
              <div className="leading-tight">
                <div className="text-xs font-semibold text-slate-900">{user.fullName}</div>
                <div className="text-[10px] text-slate-500">{user.roleMeta.shortLabel}</div>
              </div>
            </div>
          </div>
        </header>

        <main
          key={user.id}
          className="flex-1 px-3 pt-3 pb-24 sm:px-6 sm:pt-5 lg:py-6 max-w-[1600px] w-full mx-auto min-w-0"
        >
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Điều hướng nhanh"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-safe"
      >
        <div
          className={clsx(
            'grid h-15',
            hasMoreDrawer
              ? 'grid-cols-5'
              : bottomNavItems.length === 4
                ? 'grid-cols-4'
                : 'grid-cols-3',
          )}
        >
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.code}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  clsx(
                    'flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold transition-colors',
                    isActive
                      ? 'text-sky-600'
                      : 'text-slate-500 active:text-slate-800',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={clsx(
                        'flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                        isActive && 'bg-sky-100 text-sky-700',
                      )}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <span className="truncate max-w-full leading-none">{item.mobileLabel}</span>
                  </>
                )}
              </NavLink>
            );
          })}

          {hasMoreDrawer && (
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className={clsx(
                'flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold transition-colors',
                isOverflowRouteActive || mobileOpen ? 'text-sky-600' : 'text-slate-500 active:text-slate-800',
              )}
            >
              <span
                className={clsx(
                  'flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                  (isOverflowRouteActive || mobileOpen) && 'bg-sky-100 text-sky-700',
                )}
              >
                <LayoutGrid className="h-4.5 w-4.5" />
              </span>
              <span className="leading-none">Thêm</span>
            </button>
          )}
        </div>
      </nav>
    </div>
  );
}

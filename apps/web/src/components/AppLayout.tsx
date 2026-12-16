import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Award,
  Cpu,
  Droplets,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ScreenCode, UserRole } from '@water/shared';
import clsx from 'clsx';
import { useAuth } from '../context/AuthContext';

interface NavItem {
  code: ScreenCode;
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { code: 'M1', label: 'M1 · Tổng quan toàn tỉnh', to: '/', icon: LayoutDashboard },
  { code: 'M2', label: 'M2 · Xếp hạng đơn vị', to: '/utilities', icon: Award },
  { code: 'M3', label: 'M3 · Bản đồ & Chi tiết trạm', to: '/stations', icon: MapPin },
  { code: 'M4', label: 'M4 · Thiết bị & Vận hành', to: '/devices', icon: Cpu },
  { code: 'M5', label: 'M5 · Sự cố & Xử lý', to: '/incidents', icon: AlertTriangle },
  { code: 'M6', label: 'M6 · Báo cáo & Ngoại kiểm', to: '/reports', icon: FileSpreadsheet },
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, demoAccounts, switchRole, switching, logout, canAccessScreen } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries();
    } finally {
      setTimeout(() => setRefreshing(false), 450);
    }
  };

  if (!user) return null;

  const visibleNavs = NAV_ITEMS.filter((n) => canAccessScreen(n.code));

  const handleRoleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const targetRole = e.target.value as UserRole;
    await switchRole({ role: targetRole });
    // Redirect to M1 if current route is forbidden in the new role
    const currentNav = NAV_ITEMS.find((n) =>
      n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to),
    );
    const targetAccount = demoAccounts.find((a) => a.role === targetRole);
    if (
      currentNav &&
      targetAccount &&
      !targetAccount.roleMeta.allowedScreens.includes(currentNav.code)
    ) {
      navigate('/');
    }
  };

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
            <div className="text-[11px] text-sky-300/90">Giám sát & Điều hành (PRD 1.0)</div>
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

          {/* Show locked screens hint so RBAC difference is crystal clear in demo */}
          {NAV_ITEMS.filter((n) => !canAccessScreen(n.code)).length > 0 && (
            <div className="mt-4 pt-4 border-t border-white/10 px-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Ngoài phạm vi vai trò
              </div>
              {NAV_ITEMS.filter((n) => !canAccessScreen(n.code)).map((locked) => (
                <div
                  key={locked.code}
                  className="flex items-center gap-2 py-1 text-xs text-slate-500"
                  title="Vai trò hiện tại không có quyền xem màn hình này theo PRD mục 2"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 opacity-50" />
                  <span className="truncate line-through">{locked.label}</span>
                </div>
              ))}
            </div>
          )}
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
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 border border-sky-200">
                  <Activity className="h-3 w-3" /> Cấu hình dự thảo PRD 1.0
                </span>
                <span className="hidden md:inline text-xs text-slate-500 truncate">
                  {user.roleMeta.scopeDescription}
                </span>
              </div>
            </div>
          </div>

          {/* Refresh + Demo Role Switcher */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Làm mới toàn bộ số liệu trên màn hình hiện tại"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-sky-600 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            {demoAccounts.length > 0 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="role-switcher"
                  className="hidden sm:inline text-xs font-medium text-slate-500"
                >
                  Vai trò demo:
                </label>
                <div className="relative flex items-center">
                  <select
                    id="role-switcher"
                    value={user.role}
                    disabled={switching}
                    onChange={handleRoleChange}
                    className="rounded-lg border border-sky-300 bg-sky-50/70 py-1.5 pl-3 pr-8 text-xs font-semibold text-sky-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  >
                    {demoAccounts.map((acc) => (
                      <option key={acc.id} value={acc.role}>
                        {acc.roleMeta.shortLabel} — {acc.fullName}
                      </option>
                    ))}
                  </select>
                  {switching && (
                    <RefreshCw className="ml-2 h-3.5 w-3.5 animate-spin text-sky-600" />
                  )}
                </div>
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

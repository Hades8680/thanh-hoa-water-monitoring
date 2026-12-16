import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, Lock, Mail, ShieldCheck, UserCheck } from 'lucide-react';
import type { UserRole } from '@water/shared';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login, switchRole, demoAccounts } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('khachhang@thanhhoa.gov.vn');
  const [password, setPassword] = useState('Password@123');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (role: UserRole) => {
    setError(null);
    setSubmitting(true);
    try {
      await switchRole({ role });
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Không thể kết nối máy chủ API.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#071a2f] via-[#0b2948] to-[#0f3f6c] flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden shadow-2xl border border-white/10 bg-white">
        {/* Left: Login Form */}
        <div className="lg:col-span-5 p-8 sm:p-10 flex flex-col justify-between bg-white">
          <div>
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-600 text-white shadow-md">
                <Droplets className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900 leading-tight">
                  Giám sát Nước sạch Thanh Hóa
                </h1>
                <p className="text-xs text-slate-500">
                  Hệ thống tổng hợp quan trắc, xét nghiệm & xử lý sự cố
                </p>
              </div>
            </div>

            <h2 className="text-xl font-bold text-slate-900 mb-1">Đăng nhập hệ thống</h2>
            <p className="text-xs text-slate-500 mb-6">
              Xác thực JWT và phân quyền theo vai trò, đơn vị cấp nước và địa bàn quản lý.
            </p>

            {error && (
              <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tài khoản (Email)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold py-2.5 text-sm shadow-sm transition disabled:opacity-60"
              >
                {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
              </button>
            </form>
          </div>

          <div className="mt-8 pt-4 border-t border-slate-100 text-[11px] text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Mật khẩu mặc định tài khoản demo: Password@123</span>
          </div>
        </div>

        {/* Right: Quick 6-Role Demo Selector */}
        <div className="lg:col-span-7 bg-slate-50 p-8 sm:p-10 border-t lg:border-t-0 lg:border-l border-slate-200">
          <div className="flex items-center gap-2 mb-1">
            <UserCheck className="w-4 h-4 text-sky-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Vào nhanh theo 6 vai trò phân quyền (PRD mục 2)
            </h3>
          </div>
          <p className="text-xs text-slate-500 mb-5">
            Bấm trực tiếp một vai trò để trải nghiệm phạm vi màn hình (M1–M6), lọc dữ liệu theo đơn
            vị/địa bàn và quyền thao tác thực tế trên backend.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {demoAccounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                disabled={submitting}
                onClick={() => handleQuickDemo(acc.role)}
                className="text-left rounded-xl border border-slate-200 bg-white p-3.5 hover:border-sky-400 hover:shadow-md transition group"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold text-sky-700 group-hover:text-sky-800">
                    {acc.roleMeta.shortLabel}
                  </span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                    {acc.roleMeta.allowedScreens.join(', ')}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-900">{acc.fullName}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                  {acc.utilityName
                    ? `Chỉ dữ liệu: ${acc.utilityName}`
                    : acc.areaName
                      ? `Chỉ địa bàn: ${acc.areaName}`
                      : acc.roleMeta.scopeDescription}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

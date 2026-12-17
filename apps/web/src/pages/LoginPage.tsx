import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Droplets,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Mail,
  ShieldCheck,
  Waves,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      setError(
        err.response?.data?.message || 'Email hoặc mật khẩu không chính xác. Vui lòng thử lại.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="relative min-h-dvh bg-[#071628] bg-cover bg-center bg-no-repeat flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundImage: "url('/login-bg.svg')" }}
    >
      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden shadow-2xl border border-sky-200/20 bg-white/95 backdrop-blur-md">
        {/* Left / Mobile Top Banner: Official System Identity & Highlights */}
        <div className="lg:col-span-6 bg-[#0b2239]/90 backdrop-blur-md p-5 sm:p-8 lg:p-10 text-white flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 lg:mb-7">
              <div className="flex h-11 w-11 lg:h-12 lg:w-12 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40">
                <Droplets className="h-6 w-6 lg:h-7 lg:w-7" />
              </div>
              <div>
                <div className="text-[10px] lg:text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                  Tỉnh Thanh Hóa
                </div>
                <h1 className="text-base lg:text-lg font-bold text-white leading-tight">
                  Giám sát Chất lượng Nước sạch
                </h1>
              </div>
            </div>

            <div className="hidden lg:block">
              <p className="text-xs text-slate-300 leading-relaxed mb-6">
                Cổng điều hành và giám sát tập trung dữ liệu quan trắc trực tuyến, kết quả xét nghiệm
                nội kiểm/ngoại kiểm, tình trạng thiết bị và quy trình xử lý sự cố cấp nước trên toàn
                địa bàn tỉnh Thanh Hóa.
              </p>

              <div className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl bg-white/5 border border-white/10 p-3">
                  <Activity className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold text-white">Quan trắc trực tuyến 24/7</div>
                    <div className="text-[11px] text-slate-300">
                      Theo dõi liên tục pH, độ đục, clo dư tự do và chỉ số tuân thủ WQCI toàn tỉnh.
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl bg-white/5 border border-white/10 p-3">
                  <Waves className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold text-white">Kiểm soát QA/QC & Xử lý sự cố</div>
                    <div className="text-[11px] text-slate-300">
                      Lưu nguyên giá trị đo gốc, cảnh báo đa cấp và theo dõi khắc phục theo quy trình
                      5 bước.
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl bg-white/5 border border-white/10 p-3">
                  <FileSpreadsheet className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold text-white">Báo cáo & Đối chiếu minh bạch</div>
                    <div className="text-[11px] text-slate-300">
                      Đối chiếu dữ liệu độc lập, ngoại kiểm y tế, xuất báo cáo Excel/PDF và lưu nhật
                      ký kiểm toán.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="hidden lg:block mt-8 pt-4 border-t border-white/10 text-[11px] text-slate-400">
            Hệ thống Giám sát & Điều hành Cấp nước sạch Tỉnh Thanh Hóa
          </div>
        </div>

        {/* Right: Clean Production Login Form */}
        <div className="lg:col-span-6 p-5 sm:p-8 lg:p-10 flex flex-col justify-center bg-white">
          <div className="mb-5 sm:mb-6">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">Đăng nhập hệ thống</h2>
            <p className="text-xs text-slate-500 mt-1">
              Sử dụng tài khoản được cấp để truy cập các phân hệ giám sát theo thẩm quyền quản lý.
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email công vụ
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="nhap.email@thanhhoa.gov.vn"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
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
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu tài khoản"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-10 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-sky-600 hover:bg-sky-700 active:bg-sky-800 text-white font-semibold py-3 sm:py-2.5 text-sm shadow-sm transition disabled:opacity-60 mt-2"
            >
              {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
            </button>
          </form>

          <div className="mt-6 sm:mt-8 pt-4 border-t border-slate-100 text-[11px] text-slate-500 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
            <span>
              Phân quyền truy cập nghiêm ngặt theo vai trò, đơn vị cấp nước và địa bàn phụ trách.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

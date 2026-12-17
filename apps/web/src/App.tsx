import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SCREEN_LABELS, type ScreenCode } from '@water/shared';
import { AppLayout } from './components/AppLayout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DevicesOpsPage } from './pages/DevicesOpsPage';
import { IncidentsPage } from './pages/IncidentsPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { ReportsLabPage } from './pages/ReportsLabPage';
import { StationMapPage } from './pages/StationMapPage';
import { UtilityRankingPage } from './pages/UtilityRankingPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: true,
      refetchInterval: 15_000,
      retry: 1,
    },
  },
});

function ProtectedRoute({
  screen,
  children,
}: {
  screen: ScreenCode;
  children: React.ReactNode;
}) {
  const { user, loading, canAccessScreen } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Đang tải phiên làm việc...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!canAccessScreen(screen)) {
    return (
      <AppLayout>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <div className="font-bold mb-1">
            Không có quyền truy cập phân hệ {SCREEN_LABELS[screen]}
          </div>
          <div>
            Tài khoản hiện tại (<b>{user.roleMeta.label}</b>) được cấp quyền truy cập các phân hệ:{' '}
            <b>
              {user.roleMeta.allowedScreens.map((sc) => SCREEN_LABELS[sc]).join(', ')}
            </b>
            .
          </div>
        </div>
      </AppLayout>
    );
  }
  return <AppLayout>{children}</AppLayout>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute screen="M1">
                  <OverviewPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/utilities"
              element={
                <ProtectedRoute screen="M2">
                  <UtilityRankingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/stations"
              element={
                <ProtectedRoute screen="M3">
                  <StationMapPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/devices"
              element={
                <ProtectedRoute screen="M4">
                  <DevicesOpsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/incidents"
              element={
                <ProtectedRoute screen="M5">
                  <IncidentsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <ProtectedRoute screen="M6">
                  <ReportsLabPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;

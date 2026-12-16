import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { RoleMeta, ScreenCode, UserRole } from '@water/shared';
import { apiClient } from '../api/client';

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
  title: string;
  role: UserRole;
  utilityId: string | null;
  utilityName: string | null;
  areaId: string | null;
  areaName: string | null;
  roleMeta: RoleMeta;
}

export interface DemoAccountItem {
  id: string;
  email: string;
  fullName: string;
  title: string;
  role: UserRole;
  utilityName: string | null;
  areaName: string | null;
  roleMeta: RoleMeta;
}

interface AuthContextValue {
  user: AuthUserProfile | null;
  demoAccounts: DemoAccountItem[];
  loading: boolean;
  switching: boolean;
  login: (email: string, password: string) => Promise<void>;
  switchRole: (roleOrUserId: { role?: UserRole; userId?: string }) => Promise<void>;
  logout: () => void;
  canAccessScreen: (screen: ScreenCode) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const demoRes = await apiClient.get<DemoAccountItem[]>('/auth/demo-accounts');
        if (active) setDemoAccounts(demoRes.data);
      } catch {
        // ignore if demo disabled or offline
      }

      const token = localStorage.getItem('water_access_token');
      if (token) {
        try {
          const meRes = await apiClient.get<AuthUserProfile>('/auth/me');
          if (active) setUser(meRes.data);
        } catch {
          localStorage.removeItem('water_access_token');
        }
      }
      if (active) setLoading(false);
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiClient.post<{ accessToken: string; user: AuthUserProfile }>(
      '/auth/login',
      { email, password },
    );
    localStorage.setItem('water_access_token', res.data.accessToken);
    queryClient.removeQueries();
    setUser(res.data.user);
  };

  const switchRole = async (payload: { role?: UserRole; userId?: string }) => {
    setSwitching(true);
    try {
      const res = await apiClient.post<{ accessToken: string; user: AuthUserProfile }>(
        '/auth/demo-switch',
        payload,
      );
      localStorage.setItem('water_access_token', res.data.accessToken);
      queryClient.removeQueries();
      setUser(res.data.user);
      await queryClient.invalidateQueries();
    } finally {
      setSwitching(false);
    }
  };

  const logout = () => {
    localStorage.removeItem('water_access_token');
    setUser(null);
    queryClient.clear();
  };

  const canAccessScreen = (screen: ScreenCode) => {
    if (!user) return false;
    return user.roleMeta.allowedScreens.includes(screen);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        demoAccounts,
        loading,
        switching,
        login,
        switchRole,
        logout,
        canAccessScreen,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

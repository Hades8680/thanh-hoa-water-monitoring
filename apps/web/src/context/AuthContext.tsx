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

interface AuthContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  canAccessScreen: (screen: ScreenCode) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    let active = true;
    async function bootstrap() {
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
        loading,
        login,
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

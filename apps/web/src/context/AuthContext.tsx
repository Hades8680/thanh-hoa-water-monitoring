import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { RoleMeta, ScreenCode, UserRole } from '@water/shared';
import { apiClient } from '../api/client';
import { sessionToken } from '../utils/session';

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
      const token = sessionToken.get();
      if (token) {
        try {
          const meRes = await apiClient.get<AuthUserProfile>('/auth/me');
          if (active) setUser(meRes.data);
        } catch {
          sessionToken.clear();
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
    sessionToken.set(res.data.accessToken);
    queryClient.removeQueries();
    setUser(res.data.user);
  };

  const logout = () => {
    sessionToken.clear();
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

import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { mobileApiRequest, type LoginPayload, type ResidentProfile } from '../lib/api';
import { clearTokens, getAccessToken, saveTokens } from '../lib/secure-storage';

interface AuthContextValue {
  user: ResidentProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: (role: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ResidentProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const reloadMe = async () => {
    const token = await getAccessToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await mobileApiRequest<ResidentProfile>('/auth/me');
      setUser(me);
    } catch {
      await clearTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reloadMe();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await mobileApiRequest<LoginPayload>('/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, password }),
    });
    await saveTokens(res.accessToken, res.refreshToken);
    const me = await mobileApiRequest<ResidentProfile>('/auth/me');
    setUser(me);
  };

  const demoLogin = async (role: string) => {
    const res = await mobileApiRequest<LoginPayload>('/auth/demo-login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ role }),
    });
    await saveTokens(res.accessToken, res.refreshToken);
    const me = await mobileApiRequest<ResidentProfile>('/auth/me');
    setUser(me);
  };

  const logout = async () => {
    try {
      await mobileApiRequest('/auth/logout', { method: 'POST', body: '{}' });
    } catch {
      // Ensure local hardware keystore is wiped even when offline
    } finally {
      await clearTokens();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, demoLogin, logout, reloadMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

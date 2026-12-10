'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { UserRole } from '@/types/rbac';
import type { User, Session } from '@supabase/supabase-js';

export interface RBACState {
  user: User | null;
  session: Session | null;
  role: UserRole;
  isHolder: boolean;
  isLCVP: boolean;
  isAdmin: boolean;
  canExecuteHandover: boolean;
  loading: boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

interface MeResponse {
  authenticated: boolean;
  role: UserRole;
  user: { id: string; email: string; name?: string; role: UserRole } | null;
}

export function useRBAC(): RBACState {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<UserRole>('requester');
  const [loading, setLoading] = useState<boolean>(true);

  const verifyWithServer = useCallback(async (token: string): Promise<MeResponse | null> => {
    try {
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return null;
      return (await res.json()) as MeResponse;
    } catch {
      return null;
    }
  }, []);

  const syncAuthState = useCallback(
    async (sbSession: Session | null) => {
      if (sbSession?.access_token) {
        const me = await verifyWithServer(sbSession.access_token);
        setSession(sbSession);
        setUser(sbSession.user ?? null);
        setRole(me?.authenticated ? me.role : 'requester');
        return;
      }

      const savedCustom =
        typeof window !== 'undefined' ? localStorage.getItem('lcau_custom_auth') : null;
      if (savedCustom) {
        try {
          const parsed = JSON.parse(savedCustom);
          const customToken: string = parsed?.token || '';
          if (customToken) {
            const me = await verifyWithServer(customToken);
            if (me?.authenticated && me.user) {
              setUser({
                id: me.user.id,
                email: me.user.email,
                user_metadata: { name: me.user.name, role: me.role },
              } as unknown as User);
              setSession({ access_token: customToken } as Session);
              setRole(me.role);
              return;
            }
          }
        } catch {
          // Malformed JSON
        }
        // Token expired, forged, unsigned legacy format, or account disabled -> clean out
        if (typeof window !== 'undefined') {
          localStorage.removeItem('lcau_custom_auth');
        }
      }

      setUser(null);
      setSession(null);
      setRole('requester');
    },
    [verifyWithServer]
  );

  const refresh = useCallback(async () => {
    try {
      const {
        data: { session: sbSession },
      } = await supabase.auth.getSession();
      await syncAuthState(sbSession);
    } finally {
      setLoading(false);
    }
  }, [syncAuthState]);

  useEffect(() => {
    refresh();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, sbSession) => {
      await syncAuthState(sbSession);
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [refresh, syncAuthState]);

  const logout = useCallback(async () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('lcau_custom_auth');
    }
    await supabase.auth.signOut().catch(() => undefined);
    setUser(null);
    setSession(null);
    setRole('requester');
  }, []);

  const isHolder = role === 'holder';
  const isLCVP = role === 'lcvp';
  const isAdmin = isHolder || isLCVP;

  return {
    user,
    session,
    role,
    isHolder,
    isLCVP,
    isAdmin,
    canExecuteHandover: isAdmin,
    loading,
    logout,
    refresh,
  };
}

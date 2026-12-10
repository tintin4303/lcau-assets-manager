import { supabase } from './supabase';
import { UserRole } from '@/types/rbac';
import { resolveUserRole } from './holder-storage';
import { verifyToken } from './auth-token';
import type { User } from '@supabase/supabase-js';

export interface AuthVerification {
  authorized: boolean;
  status: number;
  error?: string;
  user?: User;
  role?: UserRole;
}

export interface Identity {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

/**
 * Resolve who is calling from the Bearer token (Supabase session or signed
 * built-in token). Returns null for anonymous / invalid / expired callers.
 */
export async function identifyRequest(request: Request): Promise<Identity | null> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;

  const token = authHeader.substring(7).trim();
  if (!token) return null;

  let id: string | undefined;
  let email: string | undefined;
  let name: string | undefined;
  let trustedRole: string | undefined;

  if (token.startsWith('custom:')) {
    const payload = verifyToken(token);
    if (payload) {
      id = payload.id;
      email = payload.email;
      name = payload.name;
    }
  } else {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser(token);
      if (user?.email) {
        id = user.id;
        email = user.email;
        name = user.user_metadata?.name || user.email.split('@')[0];
        trustedRole = user.app_metadata?.role;
      }
    } catch {
      // Supabase unreachable or token malformed -> treated as unauthenticated
    }
  }

  if (!email) return null;

  return {
    id: id || email,
    email,
    name: name || email.split('@')[0],
    role: await resolveUserRole(email, trustedRole),
  };
}

/**
 * Verify that the incoming request is authenticated and has one of the allowed roles.
 */
export async function verifyRole(
  request: Request,
  allowedRoles: UserRole[] = ['holder', 'lcvp']
): Promise<AuthVerification> {
  const identity = await identifyRequest(request);

  if (!identity) {
    return {
      authorized: false,
      status: 401,
      error: 'Your session has expired. Please sign in again.',
    };
  }

  const user = {
    id: identity.id,
    email: identity.email,
    user_metadata: { role: identity.role, name: identity.name },
  } as unknown as User;

  if (!allowedRoles.includes(identity.role)) {
    return {
      authorized: false,
      status: 403,
      error: 'You do not have permission to perform this action.',
      user,
      role: identity.role,
    };
  }

  return { authorized: true, status: 200, user, role: identity.role };
}

/**
 * Backwards compatibility helper for admin actions
 */
export async function verifyAdmin(request: Request): Promise<{ authorized: boolean; error?: string; status?: number; role?: UserRole; user?: User }> {
  const result = await verifyRole(request, ['holder', 'lcvp']);
  return {
    authorized: result.authorized,
    error: result.error,
    status: result.status,
    role: result.role,
    user: result.user,
  };
}

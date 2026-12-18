import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, type UserRole } from '../db/schema.ts';

export interface DbUser {
  id: string;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  orgId: string | null;
  role: UserRole;
  isSuperAdmin: boolean;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUser;
}

function isConfiguredSuperAdmin(email: string): boolean {
  const configured = (process.env['SUPER_ADMIN_EMAILS'] || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const normalized = email.trim().toLowerCase();
  if (configured.includes(normalized)) return true;
  return false;
}

export async function syncUserFromToken(token: DecodedIdToken): Promise<DbUser> {
  const email = (token.email || '').trim().toLowerCase();
  const fullName =
    (typeof token.name === 'string' && token.name.trim()) ||
    email.split('@')[0] ||
    'Contractor User';
  const avatarUrl = typeof token.picture === 'string' ? token.picture : null;

  const existing = await db.select().from(users).where(eq(users.uid, token.uid)).limit(1);
  if (existing[0]) {
    const shouldPromote = isConfiguredSuperAdmin(email) && !existing[0].isSuperAdmin;
    if (shouldPromote || (avatarUrl && existing[0].avatarUrl !== avatarUrl)) {
      const updated = await db
        .update(users)
        .set({
          email: email || existing[0].email,
          avatarUrl: avatarUrl ?? existing[0].avatarUrl,
          ...(shouldPromote ? { isSuperAdmin: true } : {}),
        })
        .where(eq(users.id, existing[0].id))
        .returning();
      return updated[0] as DbUser;
    }
    return existing[0] as DbUser;
  }

  // First user ever created in the platform gets Super Admin capability so the owner can inspect the admin console.
  const anyUser = await db.select({ id: users.id }).from(users).limit(1);
  const grantSuperAdmin = anyUser.length === 0 || isConfiguredSuperAdmin(email);

  const inserted = await db
    .insert(users)
    .values({
      uid: token.uid,
      email,
      fullName,
      avatarUrl,
      role: 'owner',
      isSuperAdmin: grantSuperAdmin,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: email || token.uid,
      },
    })
    .returning();

  return inserted[0] as DbUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.dbUser = await syncUserFromToken(decoded);
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired session token' });
  }
};

export const requireOrg = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.dbUser?.orgId) {
    res.status(403).json({ error: 'Please complete organization setup first.', code: 'ORG_REQUIRED' });
    return;
  }
  if (!req.dbUser.isActive) {
    res.status(403).json({ error: 'Your account has been deactivated by your organization admin.' });
    return;
  }
  next();
};

export const requireRole = (allowed: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowed.includes(req.dbUser.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
};

export const requireSuperAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.dbUser?.isSuperAdmin) {
    res.status(403).json({ error: 'Platform administrator access required.' });
    return;
  }
  next();
};

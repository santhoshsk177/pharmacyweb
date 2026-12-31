import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { admins, auditLogs, pharmacists, users } from '../db/schema.ts';

const INITIAL_ADMIN_EMAIL = 'santhosh177sk@gmail.com';

export interface AppUserRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  avatarUrl: string | null;
  preferredLanguage: string;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUserRecord;
}

export async function upsertUserFromFirebase(decoded: DecodedIdToken): Promise<AppUserRecord> {
  const email = (decoded.email ?? `${decoded.uid}@users.local`).toLowerCase();
  const displayName = decoded.name ?? email.split('@')[0] ?? 'Customer';
  const avatarUrl = decoded.picture ?? null;
  const shouldBeInitialAdmin = email === INITIAL_ADMIN_EMAIL.toLowerCase();

  try {
    const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    const targetRole = shouldBeInitialAdmin ? 'admin' : existing[0]?.role ?? 'customer';

    const inserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        fullName: existing[0]?.fullName ?? displayName,
        avatarUrl,
        role: targetRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          avatarUrl: avatarUrl ?? existing[0]?.avatarUrl ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();

    const userRow = inserted[0];

    if (shouldBeInitialAdmin && userRow) {
      await db
        .insert(admins)
        .values({
          userId: userRow.id,
          department: 'Pharmacy Operations',
          accessLevel: 'super_admin',
          notes: 'Primary store administrator',
        })
        .onConflictDoNothing({ target: admins.userId });

      await db
        .insert(pharmacists)
        .values({
          userId: userRow.id,
          licenseNumber: 'TNPC-2026-0001',
          stateCouncil: 'Tamil Nadu Pharmacy Council',
          qualification: 'M.Pharm (Clinical Pharmacy)',
          isVerified: true,
        })
        .onConflictDoNothing({ target: pharmacists.userId });
    }

    return {
      id: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      fullName: userRow.fullName,
      phone: userRow.phone,
      role: userRow.role,
      avatarUrl: userRow.avatarUrl,
      preferredLanguage: userRow.preferredLanguage,
      isActive: userRow.isActive,
    };
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to verify account right now. Please try again.', { cause: error });
  }
}

export async function writeAuditLog(params: {
  actor: AppUserRecord;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      details: params.details ?? {},
      ipAddress: params.ipAddress ?? null,
    });
  } catch (error) {
    console.error('Audit log write failed:', error);
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in to access this feature.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.appUser = await upsertUserFromFirebase(decoded);
    if (!req.appUser.isActive) {
      res.status(403).json({ error: 'This account is currently disabled.' });
      return;
    }
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        req.firebaseUser = decoded;
        req.appUser = await upsertUserFromFirebase(decoded);
      } catch {
        // Proceed unauthenticated for optional public routes
      }
    }
  }
  next();
};

export const requireAdminOrPharmacist = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  const role = req.appUser?.role;
  if (role !== 'admin' && role !== 'pharmacist') {
    res.status(403).json({ error: 'Admin or pharmacist authorization is required.' });
    return;
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (req.appUser?.role !== 'admin') {
    res.status(403).json({ error: 'Administrator authorization is required.' });
    return;
  }
  next();
};

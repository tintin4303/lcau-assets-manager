import fs from 'fs';
import path from 'path';
import { CategoryHolderAssignment, AccountRecord, UserRole } from '@/types/rbac';

const DATA_DIR = path.join(process.cwd(), 'data');
const STORAGE_FILE = path.join(DATA_DIR, 'rbac-data.json');

interface RBACData {
  assignments: Record<string, CategoryHolderAssignment>;
  accounts: AccountRecord[];
}

const DEFAULT_DATA: RBACData = {
  assignments: {
    Stationary: {
      category: 'Stationary',
      holderName: 'Tin',
      holderEmail: 'nyunttin@aiesec.net',
      storageLocation: 'Student Lounge Locker 4A',
      lastUpdated: new Date().toISOString(),
    },
    Decoration: {
      category: 'Decoration',
      holderName: 'Alyssa Intawong',
      holderEmail: 'alyssa.intawong@aiesec.net',
      storageLocation: 'Student Lounge Cabinet 2',
      lastUpdated: new Date().toISOString(),
    },
    General: {
      category: 'General',
      holderName: 'Tin',
      holderEmail: 'nyunttin@aiesec.net',
      storageLocation: 'Student Lounge Locker 4A',
      lastUpdated: new Date().toISOString(),
    },
  },
  accounts: [
    {
      id: 'acc-1',
      email: 'nyunttin@aiesec.net',
      name: 'Tin',
      role: 'holder',
      assignedCategory: 'Stationary & General',
      createdAt: '2026-09-01T00:00:00Z',
      status: 'active',
    },
    {
      id: 'acc-2',
      email: 'alyssa.intawong@aiesec.net',
      name: 'Alyssa Intawong',
      role: 'lcvp',
      createdAt: '2026-09-01T00:00:00Z',
      status: 'active',
    },
  ],
};

function readData(): RBACData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORAGE_FILE)) {
      fs.writeFileSync(STORAGE_FILE, JSON.stringify(DEFAULT_DATA, null, 2), 'utf8');
      return DEFAULT_DATA;
    }
    const raw = fs.readFileSync(STORAGE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading RBAC storage:', err);
    return DEFAULT_DATA;
  }
}

function writeData(data: RBACData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORAGE_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Error writing RBAC storage:', err);
  }
}

export function getHolderAssignments(): CategoryHolderAssignment[] {
  const data = readData();
  return Object.values(data.assignments);
}

export function updateHolderAssignment(assignment: Partial<CategoryHolderAssignment> & { category: string }): CategoryHolderAssignment {
  const data = readData();
  const cat = assignment.category;
  const existing = data.assignments[cat] || {
    category: cat as 'Stationary' | 'Decoration' | 'General',
    holderName: '',
    holderEmail: '',
    storageLocation: '',
    lastUpdated: new Date().toISOString(),
  };

  const updated: CategoryHolderAssignment = {
    ...existing,
    ...assignment,
    category: cat as 'Stationary' | 'Decoration' | 'General',
    lastUpdated: new Date().toISOString(),
  };

  data.assignments[cat] = updated;
  writeData(data);
  return updated;
}

export function getAccounts(): AccountRecord[] {
  const data = readData();
  return data.accounts;
}

export function createOrUpdateAccount(account: Partial<AccountRecord> & { email: string }): AccountRecord {
  const data = readData();
  const existingIndex = data.accounts.findIndex((a) => a.email.toLowerCase() === account.email.toLowerCase());

  if (existingIndex >= 0) {
    // Ignore undefined fields so partial updates never wipe stored values
    const patch = Object.fromEntries(
      Object.entries(account).filter(([, v]) => v !== undefined)
    ) as Partial<AccountRecord>;
    const updated = {
      ...data.accounts[existingIndex],
      ...patch,
    };
    data.accounts[existingIndex] = updated;
    writeData(data);
    return updated;
  } else {
    const newAccount: AccountRecord = {
      id: `acc-${Date.now()}`,
      email: account.email.toLowerCase(),
      name: account.name || account.email.split('@')[0],
      ...(account.password ? { password: account.password } : {}),
      role: account.role || 'holder',
      assignedCategory: account.assignedCategory || '',
      createdAt: new Date().toISOString(),
      status: account.status || 'active',
    };
    data.accounts.push(newAccount);
    writeData(data);
    return newAccount;
  }
}

export function deleteAccount(id: string): boolean {
  const data = readData();
  const initialLength = data.accounts.length;
  data.accounts = data.accounts.filter((a) => a.id !== id);
  if (data.accounts.length !== initialLength) {
    writeData(data);
    return true;
  }
  return false;
}

/**
 * Resolve the effective role for an authenticated identity.
 *
 * Only server-controlled sources are trusted:
 *  1. The account directory (disabled accounts get no privileges)
 *  2. LCVP_EMAILS environment allow-list
 *  3. Supabase `app_metadata.role` (only writable with the service key —
 *     never `user_metadata`, which users can edit themselves)
 * Everyone else is a plain requester.
 */
export function resolveUserRole(email: string, trustedRole?: string): UserRole {
  const normalized = email.toLowerCase();

  const match = readData().accounts.find((a) => a.email.toLowerCase() === normalized);
  if (match) {
    return match.status === 'disabled' ? 'requester' : match.role;
  }

  const lcvpEmails = (process.env.LCVP_EMAILS || 'alyssa.intawong@aiesec.net')
    .toLowerCase()
    .split(',')
    .map((e) => e.trim());
  if (lcvpEmails.includes(normalized)) return 'lcvp';

  if (trustedRole === 'lcvp' || trustedRole === 'holder') return trustedRole;

  return 'requester';
}

/** Account records safe to send to a browser (no password hashes). */
export function toPublicAccount(account: AccountRecord): Omit<AccountRecord, 'password'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { password, ...safe } = account;
  return safe;
}

export function countActiveLcvps(excludingId?: string): number {
  return readData().accounts.filter(
    (a) => a.role === 'lcvp' && a.status !== 'disabled' && a.id !== excludingId
  ).length;
}

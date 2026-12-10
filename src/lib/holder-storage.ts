import fs from 'fs';
import path from 'path';
import { getSheets } from '@/lib/google-sheets';
import { CategoryHolderAssignment, AccountRecord, UserRole } from '@/types/rbac';

const DATA_DIR = path.join(process.cwd(), 'data');
const STORAGE_FILE = path.join(DATA_DIR, 'rbac-data.json');
const RBAC_SHEET = '_RBAC';
const CATEGORY_ORDER: Array<'Stationary' | 'Decoration' | 'General'> = [
  'Stationary',
  'Decoration',
  'General',
];

export interface RBACData {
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
      lastUpdated: '2026-12-10T14:37:00.000Z',
    },
    Decoration: {
      category: 'Decoration',
      holderName: 'Khin La Pyae Won',
      holderEmail: 'khinlapyaewon@aiesec.net',
      storageLocation: 'Student Lounge Cabinet 2',
      lastUpdated: '2026-12-10T14:37:00.000Z',
    },
    General: {
      category: 'General',
      holderName: 'Thaw Thaw Theint Thu',
      holderEmail: 'thawthawtheintthu@aiesec.net',
      storageLocation: 'Student Lounge Locker 4A',
      lastUpdated: '2026-12-10T14:37:00.000Z',
    },
  },
  accounts: [
    {
      id: 'acc-1',
      email: 'nyunttin@aiesec.net',
      name: 'Tin',
      password: '$2b$10$oZocw9VntmIDzstx2xTYUOw2G9fXjH6oWVUnsTzGqh1Vu2BVXtcGy',
      role: 'holder',
      assignedCategory: 'Stationary',
      createdAt: '2026-09-01T00:00:00Z',
      status: 'active',
    },
    {
      id: 'acc-2',
      email: 'alyssa.intawong@aiesec.net',
      name: 'Alyssa Intawong',
      password: '$2b$10$sIgWcMhfVtqptENtmH5Rk.HpsbGP1pwu9FgL2r/p41LjWRiiSLuaK',
      role: 'lcvp',
      createdAt: '2026-09-01T00:00:00Z',
      status: 'active',
    },
    {
      id: 'acc-3',
      email: 'khinlapyaewon@aiesec.net',
      name: 'Khin La Pyae Won',
      password: '$2b$10$xA9pzcFTsRMtf0D9AoI6fusZo/W8Yhqkl2P8CNH6YN7etJQwnADv.',
      role: 'holder',
      assignedCategory: 'Decoration',
      createdAt: '2026-12-10T14:37:00.000Z',
      status: 'active',
    },
    {
      id: 'acc-4',
      email: 'thawthawtheintthu@aiesec.net',
      name: 'Thaw Thaw Theint Thu',
      password: '$2b$10$FKomCxGMHUGiJdHfsRUT7OC7IdyNvngs7K7lY2/k/UI.4LcVYNQ9a',
      role: 'holder',
      assignedCategory: 'General',
      createdAt: '2026-12-10T14:37:00.000Z',
      status: 'active',
    },
  ],
};

// Short-lived in-memory cache per instance to avoid redundant Sheets calls on parallel API hits
const CACHE_TTL_MS = 4000;
let cachedData: RBACData | null = null;
let cachedAt = 0;

let rbacLock: Promise<void> = Promise.resolve();
function withRbacLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = rbacLock;
  let release!: () => void;
  rbacLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev.then(fn).finally(() => release());
}

function cloneData(data: RBACData): RBACData {
  return JSON.parse(JSON.stringify(data)) as RBACData;
}

function readLocalSeed(): RBACData {
  try {
    if (fs.existsSync(STORAGE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORAGE_FILE, 'utf8')) as RBACData;
      if (parsed && Array.isArray(parsed.accounts) && parsed.assignments) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return cloneData(DEFAULT_DATA);
}

function tryMirrorLocalFile(data: RBACData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORAGE_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Expected on read-only serverless filesystems (e.g. Vercel); Google Sheets is primary store.
  }
}

function serializeToRows(data: RBACData): string[][] {
  const rows: string[][] = [
    ['TYPE', 'KEY_OR_ID', 'EMAIL_OR_NAME', 'NAME_OR_EMAIL', 'PW_OR_LOC', 'ROLE_OR_UPDATED', 'CATEGORY', 'STATUS', 'CREATED_AT'],
  ];

  for (const cat of CATEGORY_ORDER) {
    const item = data.assignments[cat] || DEFAULT_DATA.assignments[cat];
    rows.push([
      'HOLDER',
      cat,
      item.holderName || '',
      item.holderEmail || '',
      item.storageLocation || '',
      item.lastUpdated || new Date().toISOString(),
      '',
      '',
      '',
    ]);
  }

  for (const acc of data.accounts) {
    rows.push([
      'ACCOUNT',
      acc.id,
      acc.email.toLowerCase(),
      acc.name || '',
      acc.password || '',
      acc.role,
      acc.assignedCategory || '',
      acc.status || 'active',
      acc.createdAt || new Date().toISOString(),
    ]);
  }

  return rows;
}

function parseFromRows(rows: string[][]): RBACData | null {
  const assignments: Record<string, CategoryHolderAssignment> = {};
  const accounts: AccountRecord[] = [];

  for (const row of rows) {
    const type = (row[0] || '').trim().toUpperCase();
    if (type === 'HOLDER') {
      const cat = (row[1] || '').trim() as 'Stationary' | 'Decoration' | 'General';
      if (!CATEGORY_ORDER.includes(cat)) continue;
      assignments[cat] = {
        category: cat,
        holderName: (row[2] || '').trim(),
        holderEmail: (row[3] || '').trim().toLowerCase(),
        storageLocation: (row[4] || '').trim(),
        lastUpdated: (row[5] || '').trim() || new Date().toISOString(),
      };
    } else if (type === 'ACCOUNT') {
      const id = (row[1] || '').trim();
      const email = (row[2] || '').trim().toLowerCase();
      if (!email) continue;
      const roleRaw = (row[5] || '').trim();
      const role: UserRole = roleRaw === 'lcvp' ? 'lcvp' : 'holder';
      const statusRaw = (row[7] || '').trim();
      const status: AccountRecord['status'] =
        statusRaw === 'disabled' || statusRaw === 'invited' ? statusRaw : 'active';

      accounts.push({
        id: id || `acc-${email}`,
        email,
        name: (row[3] || '').trim() || email.split('@')[0],
        ...(row[4] ? { password: row[4] } : {}),
        role,
        assignedCategory: (row[6] || '').trim(),
        status,
        createdAt: (row[8] || '').trim() || new Date().toISOString(),
      });
    }
  }

  if (accounts.length === 0) return null;

  for (const cat of CATEGORY_ORDER) {
    if (!assignments[cat]) {
      assignments[cat] = cloneData(DEFAULT_DATA).assignments[cat];
    }
  }

  return { assignments, accounts };
}

async function ensureRbacSheetExists(): Promise<void> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error('GOOGLE_SHEET_ID is not configured.');

  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties.title',
  });
  const exists = meta.data.sheets?.some((s) => s.properties?.title === RBAC_SHEET);
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          {
            addSheet: {
              properties: {
                title: RBAC_SHEET,
                hidden: true,
              },
            },
          },
        ],
      },
    });
  }
}

async function writeDataToSheets(data: RBACData): Promise<void> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error('GOOGLE_SHEET_ID is not configured.');

  await ensureRbacSheetExists();

  const rows = serializeToRows(data);

  await sheets.spreadsheets.values.clear({
    spreadsheetId,
    range: `${RBAC_SHEET}!A1:I300`,
  });

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${RBAC_SHEET}!A1`,
    valueInputOption: 'RAW',
    requestBody: { values: rows },
  });

  cachedData = cloneData(data);
  cachedAt = Date.now();
  tryMirrorLocalFile(data);
}

async function readData(forceFresh = false): Promise<RBACData> {
  if (!forceFresh && cachedData && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cloneData(cachedData);
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId || !process.env.GOOGLE_CLIENT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) {
    return readLocalSeed();
  }

  try {
    const sheets = await getSheets();
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${RBAC_SHEET}!A2:I300`,
    });
    const parsed = parseFromRows((res.data.values as string[][]) || []);
    if (parsed) {
      cachedData = cloneData(parsed);
      cachedAt = Date.now();
      return parsed;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // If _RBAC tab doesn't exist yet, initialize and seed it from local rbac-data.json
    if (!msg.includes('Unable to parse range') && !msg.includes('not found')) {
      console.error('Error reading _RBAC sheet, seeding/falling back:', msg);
    }
  }

  const seed = readLocalSeed();
  try {
    await writeDataToSheets(seed);
  } catch (seedErr) {
    console.error('Failed to initialize _RBAC sheet:', seedErr);
  }
  return seed;
}

export async function getHolderAssignments(): Promise<CategoryHolderAssignment[]> {
  const data = await readData();
  return CATEGORY_ORDER.map((cat) => data.assignments[cat] || DEFAULT_DATA.assignments[cat]);
}

export async function updateHolderAssignment(
  assignment: Partial<CategoryHolderAssignment> & { category: string },
  autoAccountPasswordHash?: string
): Promise<CategoryHolderAssignment> {
  return withRbacLock(async () => {
    const data = await readData(true);
    const cat = assignment.category as 'Stationary' | 'Decoration' | 'General';
    const existing = data.assignments[cat] || {
      category: cat,
      holderName: '',
      holderEmail: '',
      storageLocation: '',
      lastUpdated: new Date().toISOString(),
    };

    const updated: CategoryHolderAssignment = {
      ...existing,
      ...assignment,
      category: cat,
      lastUpdated: new Date().toISOString(),
    };

    data.assignments[cat] = updated;

    // Keep accounts directory in sync when assigning a holder email to a category
    if (updated.holderEmail) {
      const normalizedEmail = updated.holderEmail.toLowerCase();
      const accIdx = data.accounts.findIndex((a) => a.email.toLowerCase() === normalizedEmail);
      if (accIdx >= 0) {
        if (data.accounts[accIdx].role === 'holder') {
          const assignedCats = CATEGORY_ORDER.filter(
            (c) => data.assignments[c]?.holderEmail?.toLowerCase() === normalizedEmail
          );
          data.accounts[accIdx].assignedCategory = assignedCats.join(' & ') || cat;
        }
        if (updated.holderName && !data.accounts[accIdx].name) {
          data.accounts[accIdx].name = updated.holderName;
        }
      } else if (autoAccountPasswordHash) {
        data.accounts.push({
          id: `acc-${Date.now()}`,
          email: normalizedEmail,
          name: updated.holderName || normalizedEmail.split('@')[0],
          password: autoAccountPasswordHash,
          role: 'holder',
          assignedCategory: cat,
          createdAt: new Date().toISOString(),
          status: 'active',
        });
      }
    }

    await writeDataToSheets(data);
    return updated;
  });
}

export async function getAccounts(): Promise<AccountRecord[]> {
  const data = await readData();
  return data.accounts;
}

export async function createOrUpdateAccount(
  account: Partial<AccountRecord> & { email: string }
): Promise<AccountRecord> {
  return withRbacLock(async () => {
    const data = await readData(true);
    const normalizedEmail = account.email.toLowerCase();
    const existingIndex = data.accounts.findIndex(
      (a) => a.email.toLowerCase() === normalizedEmail
    );

    let saved: AccountRecord;
    if (existingIndex >= 0) {
      const patch = Object.fromEntries(
        Object.entries(account).filter(([, v]) => v !== undefined)
      ) as Partial<AccountRecord>;
      saved = {
        ...data.accounts[existingIndex],
        ...patch,
        email: normalizedEmail,
      };
      data.accounts[existingIndex] = saved;
    } else {
      saved = {
        id: `acc-${Date.now()}`,
        email: normalizedEmail,
        name: account.name || normalizedEmail.split('@')[0],
        ...(account.password ? { password: account.password } : {}),
        role: account.role || 'holder',
        assignedCategory: account.assignedCategory || '',
        createdAt: new Date().toISOString(),
        status: account.status || 'active',
      };
      data.accounts.push(saved);
    }

    await writeDataToSheets(data);
    return saved;
  });
}

export async function deleteAccount(id: string): Promise<boolean> {
  return withRbacLock(async () => {
    const data = await readData(true);
    const initialLength = data.accounts.length;
    data.accounts = data.accounts.filter((a) => a.id !== id);
    if (data.accounts.length !== initialLength) {
      await writeDataToSheets(data);
      return true;
    }
    return false;
  });
}

export async function resolveUserRole(email: string, trustedRole?: string): Promise<UserRole> {
  const normalized = email.toLowerCase();
  const data = await readData();

  const match = data.accounts.find((a) => a.email.toLowerCase() === normalized);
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

export function toPublicAccount(account: AccountRecord): Omit<AccountRecord, 'password'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { password, ...safe } = account;
  return safe;
}

export async function countActiveLcvps(excludingId?: string): Promise<number> {
  const data = await readData();
  return data.accounts.filter(
    (a) => a.role === 'lcvp' && a.status !== 'disabled' && a.id !== excludingId
  ).length;
}

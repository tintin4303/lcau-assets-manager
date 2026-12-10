import { google } from 'googleapis';
import { Asset, AssetCategory, CreateAssetInput, UpdateAssetInput } from '@/types/asset';
import { extractGoogleDriveId } from '@/lib/image-utils';
import { normalizeReqByKey, parseReqBy } from '@/lib/requester-utils';

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
];

function getAuth() {
  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY;

  if (!clientEmail || !privateKey) {
    throw new Error('Google Service Account credentials missing in environment variables.');
  }

  return new google.auth.GoogleAuth({
    credentials: {
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, '\n'),
    },
    scopes: SCOPES,
  });
}

export async function getSheets() {
  const auth = getAuth();
  return google.sheets({ version: 'v4', auth });
}

export async function getDrive() {
  const auth = getAuth();
  return google.drive({ version: 'v3', auth });
}

export const CATEGORIES: AssetCategory[] = ['Stationary', 'Decoration', 'General'];

const DEFAULT_SHEET_IDS: Record<AssetCategory, number> = {
  Stationary: 613491335,
  Decoration: 1752392028,
  General: 1516794630,
};

/**
 * Fetch all assets across the three tabs simultaneously using batchGet.
 */
export async function fetchAllAssets(): Promise<Asset[]> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  if (!spreadsheetId) {
    throw new Error('GOOGLE_SHEET_ID is not configured.');
  }

  const ranges = CATEGORIES.map((cat) => `${cat}!A5:I`);

  const response = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges,
    valueRenderOption: 'FORMATTED_VALUE',
  });

  const valueRanges = response.data.valueRanges || [];
  const assets: Asset[] = [];

  valueRanges.forEach((rangeObj, index) => {
    const category = CATEGORIES[index];
    const rows = rangeObj.values || [];

    rows.forEach((row, rowOffset) => {
      // Row 5 in Google Sheets is rowOffset 0, so actual 1-based sheet row = 5 + rowOffset
      const sheetRowIndex = 5 + rowOffset;
      const id = (row[0] || '').toString().trim();
      const name = (row[1] || '').toString().trim();

      // Only consider rows that have at least an ID or a Name, and skip repeated table subheaders
      if (!id && !name) return;
      if (id.toLowerCase() === 'asset_id' || name.toLowerCase() === 'asset name') return;

      const rawTotal = (row[2] || '').toString().trim();
      const rawRemaining = (row[3] || '').toString().trim();
      const unit = (row[4] || '').toString().trim();
      const image = (row[5] || '').toString().trim();
      const statusRaw = (row[6] || '').toString().trim().toUpperCase();
      const status = statusRaw === 'IN' || statusRaw === 'OUT' ? statusRaw : (statusRaw ? 'OUT' : '');
      const reqBy = (row[7] || '').toString().trim();
      const reqQty = parseInt(row[8], 10) || 0;

      // Handle numeric vs text specifications (e.g. "3 thick, 3 thin" or "20 (2 white)")
      const isNumericTotal = /^\d+$/.test(rawTotal);
      const totalQty = isNumericTotal ? parseInt(rawTotal, 10) : (rawTotal || 0);

      let remainingQty: string | number;
      if (status === 'OUT') {
        remainingQty = 0;
      } else if (isNumericTotal) {
        if (reqQty > 0) {
          remainingQty = Math.max(0, (totalQty as number) - reqQty);
        } else {
          const parsedRemaining = parseInt(rawRemaining, 10);
          remainingQty = !isNaN(parsedRemaining) ? parsedRemaining : (totalQty as number);
        }
      } else {
        remainingQty = rawRemaining && !rawRemaining.startsWith('#') ? rawRemaining : rawTotal;
      }

      assets.push({
        id,
        name,
        totalQty,
        remainingQty,
        unit,
        image,
        status: status as Asset['status'],
        reqBy,
        reqQty,
        category,
        rowIndex: sheetRowIndex,
      });
    });
  });

  return assets;
}

/**
 * Create / append a new asset to the corresponding category tab.
 */
export async function createAsset(data: CreateAssetInput): Promise<void> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  if (!spreadsheetId) {
    throw new Error('GOOGLE_SHEET_ID is not configured.');
  }

  // Get current row count to place correct formula in Column D (=C{row}-I{row})
  const rangeCheck = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${data.category}!A:A`,
  });
  const currentTotalRows = (rangeCheck.data.values || []).length;
  const nextRowNumber = currentTotalRows + 1;

  const rowValues = [
    safeCell(data.id),
    safeCell(data.name),
    data.totalQty,
    `=C${nextRowNumber}-I${nextRowNumber}`,
    safeCell(data.unit || ''),
    safeCell(data.image || ''),
    data.status,
    safeCell(data.reqBy || ''),
    data.reqQty || 0,
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${data.category}!A:I`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: {
      values: [rowValues],
    },
  });
}

/**
 * Update an existing asset row in the specified category tab.
 */
export async function updateAsset(
  category: AssetCategory,
  rowIndex: number,
  data: UpdateAssetInput
): Promise<void> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  if (!spreadsheetId) {
    throw new Error('GOOGLE_SHEET_ID is not configured.');
  }

  // Read current row values first to merge partial updates
  const currentRange = `${category}!A${rowIndex}:I${rowIndex}`;
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: currentRange,
  });

  const existingRow = existing.data.values?.[0] || [];
  const id = existingRow[0] || '';
  const name = data.name !== undefined ? data.name : (existingRow[1] || '');
  const rawExistingTotal = existingRow[2] || '';
  const totalQty = data.totalQty !== undefined
    ? data.totalQty
    : (/^\d+$/.test(rawExistingTotal) ? parseInt(rawExistingTotal, 10) : rawExistingTotal);
  const unit = data.unit !== undefined ? data.unit : (existingRow[4] || '');
  const image = data.image !== undefined ? data.image : (existingRow[5] || '');
  const status = data.status !== undefined ? data.status : (existingRow[6] || 'IN');
  const reqBy = data.reqBy !== undefined ? data.reqBy : (existingRow[7] || '');
  const reqQty = data.reqQty !== undefined ? data.reqQty : (parseInt(existingRow[8], 10) || 0);

  // If a new image was uploaded and it replaces an existing Google Drive image, clean up the old file in Drive
  const oldImage = existingRow[5] || '';
  if (data.image && data.image !== oldImage) {
    const oldDriveId = extractGoogleDriveId(oldImage);
    const newDriveId = extractGoogleDriveId(data.image);
    if (oldDriveId && oldDriveId !== newDriveId) {
      try {
        const drive = await getDrive();
        await drive.files.update({
          fileId: oldDriveId,
          supportsAllDrives: true,
          requestBody: { trashed: true },
        });
      } catch (err) {
        console.warn('Could not trash replaced Drive file:', err);
      }
    }
  }

  const updatedRow = [
    id,
    safeCell(String(name)),
    totalQty,
    `=C${rowIndex}-I${rowIndex}`,
    safeCell(String(unit)),
    safeCell(String(image)),
    status,
    safeCell(String(reqBy)),
    reqQty,
  ];

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: currentRange,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [updatedRow],
    },
  });
}

/**
 * Delete a specific asset row from its category tab.
 */
export async function deleteAsset(category: AssetCategory, rowIndex: number): Promise<void> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  if (!spreadsheetId) {
    throw new Error('GOOGLE_SHEET_ID is not configured.');
  }

  // Check if asset has a Google Drive image to clean up
  try {
    const existing = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${category}!F${rowIndex}`,
    });
    const imageVal = existing.data.values?.[0]?.[0];
    const driveId = imageVal ? extractGoogleDriveId(String(imageVal)) : null;
    if (driveId) {
      const drive = await getDrive();
      await drive.files.update({
        fileId: driveId,
        supportsAllDrives: true,
        requestBody: { trashed: true },
      });
    }
  } catch (cleanErr) {
    console.warn('Could not trash Drive file on asset deletion:', cleanErr);
  }

  // Find sheetId for the category
  let sheetId = DEFAULT_SHEET_IDS[category];
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    const match = meta.data.sheets?.find((s) => s.properties?.title === category);
    if (match && match.properties?.sheetId !== undefined && match.properties.sheetId !== null) {
      sheetId = match.properties.sheetId;
    }
  } catch {
    // fallback to DEFAULT_SHEET_IDS
  }

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: rowIndex - 1, // 0-indexed start (inclusive)
              endIndex: rowIndex,       // 0-indexed end (exclusive)
            },
          },
        },
      ],
    },
  });
}

export interface BatchRequestItem {
  category: AssetCategory;
  rowIndex: number;
  reqQty: number;
}

/**
 * Batch update multiple asset requests in a single atomic Google Sheets API call.
 * Sets Status to IN (Pending Handover), Req By to requester, and Req Qty to requested amount.
 */
export async function batchRequestAssets(
  reqBy: string,
  items: BatchRequestItem[]
): Promise<void> {
  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  if (!spreadsheetId) {
    throw new Error('GOOGLE_SHEET_ID is not configured.');
  }

  const data = items.map((item) => ({
    range: `${item.category}!G${item.rowIndex}:I${item.rowIndex}`,
    values: [['IN', reqBy.trim(), item.reqQty]],
  }));

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      // RAW: member-entered text must never be interpreted as a formula
      valueInputOption: 'RAW',
      data,
    },
  });
}

export interface BatchStatusItem {
  category: AssetCategory;
  rowIndex: number;
}

/**
 * Batch update status (OUT for handover, IN for return) across multiple assets
 * in a single atomic Google Sheets API call.
 * - OUT: sets Column G to 'OUT' while preserving Req By (H) and Req Qty (I).
 * - IN: sets Column G to 'IN', clears Req By (H), and resets Req Qty (I) to 0.
 */
export async function batchUpdateAssetStatus(
  items: BatchStatusItem[],
  status: 'IN' | 'OUT'
): Promise<void> {
  if (items.length === 0) return;

  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  if (!spreadsheetId) {
    throw new Error('GOOGLE_SHEET_ID is not configured.');
  }

  const data = items.map((item) =>
    status === 'OUT'
      ? {
          range: `${item.category}!G${item.rowIndex}`,
          values: [['OUT']],
        }
      : {
          range: `${item.category}!G${item.rowIndex}:I${item.rowIndex}`,
          values: [['IN', '', 0]],
        }
  );

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: 'USER_ENTERED',
      data,
    },
  });
}

// ───────────────────────────────────────────────────────────────────────────
// Concurrency + integrity helpers
// ───────────────────────────────────────────────────────────────────────────

/**
 * Neutralise spreadsheet formula injection: text that starts with = + - @
 * would be evaluated by Sheets when written with USER_ENTERED.
 */
export function safeCell(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

let lockChain: Promise<unknown> = Promise.resolve();

/**
 * Serialise read-check-write sequences within this server process so two
 * simultaneous requests cannot both claim the same asset.
 */
export function withSheetLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lockChain.then(fn);
  lockChain = run.catch(() => undefined);
  return run;
}

export class RowConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RowConflictError';
  }
}

export interface RowSnapshot {
  category: AssetCategory;
  rowIndex: number;
  id: string;
  name: string;
  status: string;
  reqBy: string;
  reqQty: number;
  total: number | null; // null when the total is a text spec such as "3 thick, 3 thin"
}

export type RowRef = { category: AssetCategory; rowIndex: number };

export function rowKey(ref: RowRef): string {
  return `${ref.category}-${ref.rowIndex}`;
}

export async function readRowSnapshots(refs: RowRef[]): Promise<Map<string, RowSnapshot>> {
  const result = new Map<string, RowSnapshot>();
  if (refs.length === 0) return result;

  const sheets = await getSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error('GOOGLE_SHEET_ID is not configured.');

  const response = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: refs.map((r) => `${r.category}!A${r.rowIndex}:I${r.rowIndex}`),
    valueRenderOption: 'FORMATTED_VALUE',
  });

  (response.data.valueRanges || []).forEach((vr, i) => {
    const row = vr.values?.[0] || [];
    const rawTotal = (row[2] || '').toString().trim();
    result.set(rowKey(refs[i]), {
      category: refs[i].category,
      rowIndex: refs[i].rowIndex,
      id: (row[0] || '').toString().trim(),
      name: (row[1] || '').toString().trim(),
      total: /^\d+$/.test(rawTotal) ? parseInt(rawTotal, 10) : null,
      status: (row[6] || '').toString().trim().toUpperCase(),
      reqBy: (row[7] || '').toString().trim(),
      reqQty: parseInt(row[8], 10) || 0,
    });
  });

  return result;
}

/**
 * Guard against acting on the wrong row after the sheet changed underneath the UI
 * (rows shift when another admin deletes an asset).
 */
export async function assertRowIdentity(
  category: AssetCategory,
  rowIndex: number,
  expectedId?: string
): Promise<RowSnapshot> {
  const snaps = await readRowSnapshots([{ category, rowIndex }]);
  const snap = snaps.get(rowKey({ category, rowIndex }));
  if (!snap || (!snap.id && !snap.name)) {
    throw new RowConflictError('This item no longer exists. Refresh the list and try again.');
  }
  if (expectedId && snap.id !== expectedId) {
    throw new RowConflictError('The inventory changed while you were working. Refresh and try again.');
  }
  return snap;
}

export type SkipReason =
  | 'missing'
  | 'changed'
  | 'not_pending'
  | 'already_out'
  | 'already_in'
  | 'unavailable'
  | 'quantity';

export interface TransitionItem extends RowRef {
  assetId?: string;
}

export interface SkippedItem extends TransitionItem {
  name: string;
  reason: SkipReason;
}

export const SKIP_MESSAGES: Record<SkipReason, string> = {
  missing: 'no longer exists',
  changed: 'moved or changed (refresh the list)',
  not_pending: 'has no pending request',
  already_out: 'is already checked out',
  already_in: 'is already in stock',
  unavailable: 'is no longer available',
  quantity: 'does not have enough stock',
};

export function describeSkipped(skipped: SkippedItem[]): string {
  return skipped
    .slice(0, 3)
    .map((s) => `${s.name || s.assetId || `row ${s.rowIndex}`} ${SKIP_MESSAGES[s.reason]}`)
    .join('; ') + (skipped.length > 3 ? `; +${skipped.length - 3} more` : '');
}

function dedupe<T extends RowRef>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = rowKey(i);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Move assets OUT (handover / direct checkout) or IN (return / cancel) after
 * re-reading the live sheet state. Items already in the target state, moved
 * rows and missing rows are skipped and reported instead of corrupting data.
 *
 * mode "handover" only allows OUT for rows with a pending request.
 */
export async function transitionAssets(
  items: TransitionItem[],
  action: 'OUT' | 'IN',
  mode: 'handover' | 'direct' = 'direct'
): Promise<{ applied: Array<TransitionItem & { name: string }>; skipped: SkippedItem[] }> {
  return withSheetLock(async () => {
    const unique = dedupe(items);
    const snaps = await readRowSnapshots(unique);
    const applied: Array<TransitionItem & { name: string }> = [];
    const skipped: SkippedItem[] = [];

    for (const item of unique) {
      const snap = snaps.get(rowKey(item));
      const name = snap?.name || '';

      if (!snap || (!snap.id && !snap.name)) {
        skipped.push({ ...item, name, reason: 'missing' });
        continue;
      }
      if (item.assetId && snap.id !== item.assetId) {
        skipped.push({ ...item, name, reason: 'changed' });
        continue;
      }

      const isOut = snap.status === 'OUT';
      const isPending = !isOut && !!snap.reqBy;

      if (action === 'OUT') {
        if (isOut) skipped.push({ ...item, name, reason: 'already_out' });
        else if (mode === 'handover' && !isPending) skipped.push({ ...item, name, reason: 'not_pending' });
        else applied.push({ ...item, name });
      } else {
        if (!isOut && !isPending) skipped.push({ ...item, name, reason: 'already_in' });
        else applied.push({ ...item, name });
      }
    }

    if (applied.length > 0) {
      await batchUpdateAssetStatus(applied, action);
    }
    return { applied, skipped };
  });
}

export interface RequestLine extends TransitionItem {
  reqQty: number;
}

/**
 * Atomically validate and record a member request. Refuses to overwrite an
 * asset that is already requested/checked out, moved, or short on stock.
 */
export async function submitAssetRequests(
  reqBy: string,
  lines: RequestLine[]
): Promise<{ ok: true } | { ok: false; problems: SkippedItem[] }> {
  return withSheetLock(async () => {
    const unique = dedupe(lines);
    const snaps = await readRowSnapshots(unique);
    const problems: SkippedItem[] = [];

    for (const line of unique) {
      const snap = snaps.get(rowKey(line));
      const name = snap?.name || '';

      if (!snap || (!snap.id && !snap.name)) {
        problems.push({ ...line, name, reason: 'missing' });
      } else if (line.assetId && snap.id !== line.assetId) {
        problems.push({ ...line, name, reason: 'changed' });
      } else if (snap.status === 'OUT' || snap.reqBy || snap.reqQty > 0) {
        problems.push({ ...line, name, reason: 'unavailable' });
      } else if (snap.total !== null && line.reqQty > snap.total) {
        problems.push({ ...line, name, reason: 'quantity' });
      }
    }

    if (problems.length > 0) return { ok: false as const, problems };

    await batchRequestAssets(
      reqBy,
      unique.map((l) => ({ category: l.category, rowIndex: l.rowIndex, reqQty: l.reqQty }))
    );
    return { ok: true as const };
  });
}

export interface PendingMutationLine extends TransitionItem {
  /** Set reqQty >= 1 to add/update in the pending request; set reqQty = 0 to remove from the request. */
  reqQty: number;
}

/**
 * Atomically modify an existing pending request bundle (before admin handover):
 * - Updates quantities for items already belonging to `targetReqBy`
 * - Adds newly chosen in-stock items to `targetReqBy`
 * - Releases items removed by the requester (`reqQty === 0`) back to available stock
 * Refuses any row that has already been marked OUT (handed over) or belongs to a different requester.
 */
export async function modifyPendingRequest(
  targetReqBy: string,
  mutations: PendingMutationLine[]
): Promise<{ ok: true; appliedCount: number } | { ok: false; problems: SkippedItem[] }> {
  const parsedTarget = parseReqBy(targetReqBy);
  if (!parsedTarget.normalizedKey) {
    return {
      ok: false,
      problems: [],
    };
  }

  return withSheetLock(async () => {
    const unique = dedupe(mutations);
    if (unique.length === 0) {
      return { ok: true as const, appliedCount: 0 };
    }

    const snaps = await readRowSnapshots(unique);
    const problems: SkippedItem[] = [];

    for (const line of unique) {
      const snap = snaps.get(rowKey(line));
      const name = snap?.name || '';

      if (!snap || (!snap.id && !snap.name)) {
        problems.push({ ...line, name, reason: 'missing' });
        continue;
      }
      if (line.assetId && snap.id !== line.assetId) {
        problems.push({ ...line, name, reason: 'changed' });
        continue;
      }
      if (snap.status === 'OUT') {
        problems.push({ ...line, name, reason: 'already_out' });
        continue;
      }

      const rowOwnerKey = normalizeReqByKey(snap.reqBy);
      const isOwnedByBundle = rowOwnerKey === parsedTarget.normalizedKey;
      const isUnclaimed = !rowOwnerKey && snap.reqQty === 0;

      if (line.reqQty <= 0) {
        // Removing an item: must currently belong to this requester bundle
        if (!isOwnedByBundle) {
          problems.push({ ...line, name, reason: 'not_pending' });
        }
      } else {
        // Updating qty or adding a new item: must be owned by this bundle or unclaimed
        if (!isOwnedByBundle && !isUnclaimed) {
          problems.push({ ...line, name, reason: 'unavailable' });
        } else if (snap.total !== null && line.reqQty > snap.total) {
          problems.push({ ...line, name, reason: 'quantity' });
        }
      }
    }

    if (problems.length > 0) {
      return { ok: false as const, problems };
    }

    const sheets = await getSheets();
    const spreadsheetId = process.env.GOOGLE_SHEET_ID;
    if (!spreadsheetId) {
      throw new Error('GOOGLE_SHEET_ID is not configured.');
    }

    const data = unique.map((line) => ({
      range: `${line.category}!G${line.rowIndex}:I${line.rowIndex}`,
      values:
        line.reqQty <= 0
          ? [['IN', '', 0]]
          : [['IN', parsedTarget.canonical, line.reqQty]],
    }));

    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data,
      },
    });

    return { ok: true as const, appliedCount: unique.length };
  });
}

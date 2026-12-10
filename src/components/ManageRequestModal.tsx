'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Plus,
  Minus,
  Trash2,
  RotateCcw,
  Search,
  Loader2,
  AlertCircle,
  ClipboardList,
  ArrowLeftRight,
  ChevronRight,
  Package,
} from 'lucide-react';
import { Asset } from '@/types/asset';
import { getThumbnailUrl } from '@/lib/image-utils';
import { normalizeReqByKey, parseReqBy, ParsedReqBy } from '@/lib/requester-utils';

export interface PendingBundleSummary {
  key: string;
  canonicalReqBy: string;
  parsed: ParsedReqBy;
  items: Asset[];
  totalUnits: number;
}

interface ManageRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  assets: Asset[];
  activeReqBy: string;
  onSelectReqBy: (canonicalReqBy: string) => void;
  onClearActiveReqBy: () => void;
  onSuccess: (message: string) => void;
  onConflictRefresh: () => void;
}

function rowId(asset: Pick<Asset, 'category' | 'rowIndex'>): string {
  return `${asset.category}-${asset.rowIndex}`;
}

function maxStockForAsset(asset: Asset): number {
  if (typeof asset.totalQty === 'number' && asset.totalQty > 0) {
    return asset.totalQty;
  }
  const parsed = parseInt(String(asset.totalQty), 10);
  return !isNaN(parsed) && parsed > 0 ? parsed : 999;
}

interface BundleEditorProps {
  bundle: PendingBundleSummary;
  allAssets: Asset[];
  canSwitch: boolean;
  onSwitchBundle: () => void;
  onClose: () => void;
  onClearActiveReqBy: () => void;
  onSuccess: (message: string) => void;
  onConflictRefresh: () => void;
}

function BundleEditor({
  bundle,
  allAssets,
  canSwitch,
  onSwitchBundle,
  onClose,
  onClearActiveReqBy,
  onSuccess,
  onConflictRefresh,
}: BundleEditorProps) {
  // Draft map: rowKey -> requested quantity (0 = marked for removal)
  const [draftQty, setDraftQty] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const item of bundle.items) {
      map[rowId(item)] = item.reqQty > 0 ? item.reqQty : 1;
    }
    return map;
  });

  // Track newly added catalog items not originally in bundle.items
  const [addedAssets, setAddedAssets] = useState<Asset[]>([]);
  const [addSearch, setAddSearch] = useState('');
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Build combined list of items shown in the editor (existing bundle items + newly added items)
  const editorItems = useMemo(() => {
    const existingKeys = new Set(bundle.items.map((i) => rowId(i)));
    const freshAdded = addedAssets
      .filter((a) => !existingKeys.has(rowId(a)))
      .map(
        (a) =>
          allAssets.find((live) => live.category === a.category && live.rowIndex === a.rowIndex) || a
      );
    return [...bundle.items, ...freshAdded];
  }, [bundle.items, addedAssets, allAssets]);

  // Available in-stock catalog items that can be added to this pending request
  const addableCatalog = useMemo(() => {
    const inEditor = new Set(editorItems.map((i) => rowId(i)));
    const q = addSearch.trim().toLowerCase();

    return allAssets
      .filter((a) => {
        if (inEditor.has(rowId(a))) return false;
        if (a.status !== 'IN' || !!a.reqBy?.trim()) return false;
        if (typeof a.remainingQty === 'number' && a.remainingQty <= 0) return false;
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [allAssets, editorItems, addSearch]);

  // Compute pending diff against live bundle items
  const mutations = useMemo(() => {
    const originalMap = new Map<string, Asset>();
    for (const item of bundle.items) {
      originalMap.set(rowId(item), item);
    }

    const diffs: Array<{
      category: Asset['category'];
      rowIndex: number;
      assetId?: string;
      reqQty: number;
    }> = [];

    for (const item of editorItems) {
      const key = rowId(item);
      const nextQty = draftQty[key] ?? 0;
      const orig = originalMap.get(key);

      if (orig) {
        const origQty = orig.reqQty > 0 ? orig.reqQty : 1;
        if (nextQty !== origQty) {
          diffs.push({
            category: item.category,
            rowIndex: item.rowIndex,
            assetId: item.id || undefined,
            reqQty: Math.max(0, nextQty),
          });
        }
      } else if (nextQty > 0) {
        diffs.push({
          category: item.category,
          rowIndex: item.rowIndex,
          assetId: item.id || undefined,
          reqQty: nextQty,
        });
      }
    }

    return diffs;
  }, [bundle.items, editorItems, draftQty]);

  const activeItemCount = editorItems.filter((i) => (draftQty[rowId(i)] ?? 0) > 0).length;
  const activeUnitCount = editorItems.reduce((sum, i) => sum + Math.max(0, draftQty[rowId(i)] ?? 0), 0);

  const handleSetQty = (asset: Asset, qty: number) => {
    const key = rowId(asset);
    const max = maxStockForAsset(asset);
    const clamped = Math.max(0, Math.min(max, qty));
    const isOriginal = bundle.items.some((b) => rowId(b) === key);

    if (clamped === 0 && !isOriginal) {
      setAddedAssets((prev) => prev.filter((a) => rowId(a) !== key));
      setDraftQty((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      return;
    }

    setDraftQty((prev) => ({ ...prev, [key]: clamped }));
  };

  const handleAddItem = (asset: Asset) => {
    const key = rowId(asset);
    setAddedAssets((prev) => (prev.some((a) => rowId(a) === key) ? prev : [...prev, asset]));
    setDraftQty((prev) => ({ ...prev, [key]: 1 }));
  };

  const handleCancelAll = () => {
    const cleared: Record<string, number> = {};
    for (const item of bundle.items) {
      cleared[rowId(item)] = 0;
    }
    setAddedAssets([]);
    setDraftQty(cleared);
  };

  const handleSave = async () => {
    if (mutations.length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const res = await fetch('/api/assets/my-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reqBy: bundle.canonicalReqBy,
          items: mutations,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          onConflictRefresh();
        }
        throw new Error(data.error || 'Could not update request.');
      }

      if (activeItemCount === 0) {
        onClearActiveReqBy();
        onClose();
        onSuccess('Pending request cancelled.');
      } else {
        onClose();
        onSuccess(`Updated request (${activeItemCount} ${activeItemCount === 1 ? 'item' : 'items'}).`);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Identity Bar */}
      <div className="px-5 py-3 bg-[#F5F6F8] border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-[#1E252B] truncate">
            {bundle.parsed.requester}
            {bundle.parsed.func ? (
              <span className="font-semibold text-[#52565E]"> · {bundle.parsed.func}</span>
            ) : null}
          </p>
          {bundle.parsed.eventName && (
            <p className="text-[11px] font-semibold text-[#037EF3] truncate">
              {bundle.parsed.eventName}
            </p>
          )}
        </div>

        {canSwitch && (
          <button
            type="button"
            onClick={onSwitchBundle}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-bold text-[#52565E] transition shrink-0"
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>Switch</span>
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="p-5 overflow-y-auto space-y-4 flex-1">
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        {/* Item List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#52565E]">
              Items ({activeItemCount}) · {activeUnitCount} units
            </span>
            {activeItemCount > 0 && (
              <button
                type="button"
                onClick={handleCancelAll}
                className="text-[11px] font-bold text-[#F85A40] hover:underline"
              >
                Remove all
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white overflow-hidden">
            {editorItems.map((item) => {
              const key = rowId(item);
              const qty = draftQty[key] ?? 0;
              const isRemoved = qty === 0;
              const max = maxStockForAsset(item);
              const thumb = getThumbnailUrl(item.image, 'sm');
              const isNewlyAdded = !bundle.items.some((b) => rowId(b) === key);

              return (
                <div
                  key={key}
                  className={`p-3 flex items-center justify-between gap-3 transition ${
                    isRemoved ? 'bg-rose-50/40 opacity-75' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                      {thumb ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={thumb}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-4 h-4 text-slate-300" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <p
                        className={`text-xs font-bold truncate ${
                          isRemoved ? 'line-through text-slate-400' : 'text-[#1E252B]'
                        }`}
                      >
                        {item.name}
                      </p>
                      <p className="text-[10px] text-slate-400 font-medium truncate">
                        {item.category}
                        {item.id ? ` · ${item.id}` : ''} · Max {max} {item.unit || ''}
                        {isNewlyAdded && (
                          <span className="ml-1.5 text-[#00C16E] font-bold">· New</span>
                        )}
                      </p>
                    </div>
                  </div>

                  {isRemoved ? (
                    <button
                      type="button"
                      onClick={() => handleSetQty(item, item.reqQty > 0 ? item.reqQty : 1)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-bold text-[#1E252B] shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => handleSetQty(item, qty - 1)}
                          className="w-6 h-6 rounded flex items-center justify-center text-slate-700 hover:bg-white transition"
                          aria-label="Decrease quantity"
                        >
                          {qty <= 1 ? (
                            <Trash2 className="w-3 h-3 text-[#F85A40]" />
                          ) : (
                            <Minus className="w-3 h-3" />
                          )}
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={max}
                          value={qty}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!isNaN(val)) handleSetQty(item, val);
                          }}
                          className="w-10 text-center text-xs font-extrabold text-[#1E252B] bg-transparent focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSetQty(item, qty + 1)}
                          disabled={qty >= max}
                          className="w-6 h-6 rounded flex items-center justify-center text-slate-700 hover:bg-white transition disabled:opacity-30 disabled:cursor-not-allowed"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSetQty(item, 0)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#F85A40] hover:bg-rose-50 transition"
                        title="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Inline Add More Items Picker */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowAddPicker((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#037EF3] hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddPicker ? 'Hide item picker' : 'Add another item to this request'}</span>
          </button>

          {showAddPicker && (
            <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-3 space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={addSearch}
                  onChange={(e) => setAddSearch(e.target.value)}
                  placeholder="Search available assets to add..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#037EF3]/20 focus:border-[#037EF3]"
                />
              </div>

              {addableCatalog.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-3">
                  No matching in-stock items.
                </p>
              ) : (
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200 rounded-lg">
                  {addableCatalog.map((asset) => {
                    const thumb = getThumbnailUrl(asset.image, 'sm');
                    return (
                      <div
                        key={rowId(asset)}
                        className="px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {thumb ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={thumb}
                                alt={asset.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Package className="w-3.5 h-3.5 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1E252B] truncate">{asset.name}</p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {asset.category} · {asset.remainingQty} {asset.unit || 'left'}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleAddItem(asset)}
                          className="shrink-0 px-2.5 py-1 rounded-md border border-[#037EF3]/40 text-[#037EF3] hover:bg-[#037EF3] hover:text-white text-[11px] font-bold transition"
                        >
                          + Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#52565E] transition"
        >
          Cancel
        </button>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving || mutations.length === 0}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed ${
            activeItemCount === 0
              ? 'bg-[#F85A40] hover:bg-[#e0482e]'
              : 'bg-[#037EF3] hover:bg-[#0264C2]'
          }`}
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>
            {activeItemCount === 0
              ? 'Cancel Pending Request'
              : `Save Changes${mutations.length > 0 ? ` (${mutations.length})` : ''}`}
          </span>
        </button>
      </div>
    </>
  );
}

export default function ManageRequestModal({
  isOpen,
  onClose,
  assets,
  activeReqBy,
  onSelectReqBy,
  onClearActiveReqBy,
  onSuccess,
  onConflictRefresh,
}: ManageRequestModalProps) {
  const [pickingBundle, setPickingBundle] = useState(false);
  const [bundleSearch, setBundleSearch] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Group all pending items (status === 'IN' && reqBy) into bundles
  const pendingBundles = useMemo<PendingBundleSummary[]>(() => {
    const map = new Map<string, PendingBundleSummary>();
    for (const asset of assets) {
      if (asset.status !== 'IN' || !asset.reqBy?.trim()) continue;
      const parsed = parseReqBy(asset.reqBy);
      if (!parsed.normalizedKey) continue;

      const existing = map.get(parsed.normalizedKey);
      if (existing) {
        existing.items.push(asset);
        existing.totalUnits += asset.reqQty > 0 ? asset.reqQty : 1;
      } else {
        map.set(parsed.normalizedKey, {
          key: parsed.normalizedKey,
          canonicalReqBy: parsed.canonical,
          parsed,
          items: [asset],
          totalUnits: asset.reqQty > 0 ? asset.reqQty : 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.parsed.requester.localeCompare(b.parsed.requester)
    );
  }, [assets]);

  const activeKey = normalizeReqByKey(activeReqBy);
  const selectedBundle = useMemo(
    () => pendingBundles.find((b) => b.key === activeKey) || null,
    [pendingBundles, activeKey]
  );

  const filteredBundles = useMemo(() => {
    const q = bundleSearch.trim().toLowerCase();
    if (!q) return pendingBundles;
    return pendingBundles.filter(
      (b) =>
        b.parsed.requester.toLowerCase().includes(q) ||
        b.parsed.eventName.toLowerCase().includes(q) ||
        b.parsed.func.toLowerCase().includes(q)
    );
  }, [pendingBundles, bundleSearch]);

  if (!isOpen) return null;

  const showFinder = pickingBundle || !selectedBundle;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden animate-in fade-in-0 zoom-in-95 duration-150 flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EBF5FF] text-[#037EF3] flex items-center justify-center">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-[#1E252B]">
                {showFinder ? 'Find Your Pending Request' : 'Edit Pending Request'}
              </h2>
              <p className="text-[11px] text-[#52565E]">
                {showFinder
                  ? 'Select your name & event to modify items before handover'
                  : 'Adjust quantities, add items, or remove items'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showFinder ? (
          <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
            {pendingBundles.length === 0 ? (
              <div className="py-10 text-center space-y-1">
                <p className="text-sm font-bold text-[#1E252B]">No pending requests</p>
                <p className="text-xs text-[#52565E]">
                  Add items from the catalog to submit a new request.
                </p>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={bundleSearch}
                    onChange={(e) => setBundleSearch(e.target.value)}
                    placeholder="Search your name or event..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#037EF3]/20 focus:border-[#037EF3]"
                  />
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  {filteredBundles.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">
                      No pending request matches &ldquo;{bundleSearch}&rdquo;.
                    </p>
                  ) : (
                    filteredBundles.map((b) => (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => {
                          onSelectReqBy(b.canonicalReqBy);
                          setPickingBundle(false);
                        }}
                        className="w-full px-4 py-3 text-left hover:bg-[#EBF5FF]/50 transition flex items-center justify-between gap-3 group"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#1E252B] truncate group-hover:text-[#037EF3]">
                            {b.parsed.requester}
                            {b.parsed.func ? (
                              <span className="font-semibold text-[#52565E]"> · {b.parsed.func}</span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-[#52565E] truncate mt-0.5">
                            {b.parsed.eventName ? `${b.parsed.eventName} · ` : ''}
                            <span className="font-semibold text-[#037EF3]">
                              {b.items.length} {b.items.length === 1 ? 'item' : 'items'} ({b.totalUnits} units)
                            </span>
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#037EF3] shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <BundleEditor
            key={`${selectedBundle.key}-${selectedBundle.items.map((i) => `${rowId(i)}:${i.reqQty}`).join(',')}`}
            bundle={selectedBundle}
            allAssets={assets}
            canSwitch={pendingBundles.length > 1}
            onSwitchBundle={() => setPickingBundle(true)}
            onClose={() => {
              setPickingBundle(false);
              onClose();
            }}
            onClearActiveReqBy={onClearActiveReqBy}
            onSuccess={onSuccess}
            onConflictRefresh={onConflictRefresh}
          />
        )}
      </div>
    </div>
  );
}

'use client';

import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useRBAC } from '@/hooks/useRBAC';
import { Asset, AssetCategory } from '@/types/asset';
import { getThumbnailUrl, getDriveViewUrl } from '@/lib/image-utils';
import { normalizeReqByKey } from '@/lib/requester-utils';
import {
  Clock,
  CheckCircle2,
  Package,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  Search,
  X,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Calendar,
  User,
} from 'lucide-react';

interface RequestItem extends Asset {
  requestStatus: 'pending_handover' | 'checked_out' | 'unknown';
}

interface ParsedRequester {
  eventName: string;
  requester: string;
  func: string;
}

interface RequestBundle {
  groupKey: string;
  rawReqBy: string;
  parsed: ParsedRequester;
  items: RequestItem[];
  pendingItems: RequestItem[];
  outItems: RequestItem[];
  totalUnits: number;
}

function parseReqBy(raw?: string): ParsedRequester {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      eventName: 'Direct Checkout',
      requester: 'Unassigned',
      func: '',
    };
  }

  const parts = trimmed
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 3) {
    return {
      requester: parts[0],
      func: parts[1],
      eventName: parts.slice(2).join(' / '),
    };
  }

  if (parts.length === 2) {
    return {
      requester: parts[0],
      func: parts[1],
      eventName: `${parts[0]} (${parts[1]})`,
    };
  }

  return {
    requester: parts[0] || trimmed,
    func: '',
    eventName: parts[0] || trimmed,
  };
}

function itemKey(item: Pick<Asset, 'category' | 'rowIndex'>): string {
  return `${item.category}-${item.rowIndex}`;
}

interface UndoState {
  item: RequestItem;
  action: 'handover' | 'return';
}

function RequestsPageContent({
  initialFilter,
}: {
  initialFilter: 'pending' | 'out' | 'all';
}) {
  const { user, role, isAdmin, session, logout, loading: authLoading } = useRBAC();
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingActionKeys, setPendingActionKeys] = useState<Set<string>>(new Set());
  const [batchLoading, setBatchLoading] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [filter, setFilter] = useState<'pending' | 'out' | 'all'>(initialFilter);
  const [categoryFilter, setCategoryFilter] = useState<'All' | AssetCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxItem, setLightboxItem] = useState<RequestItem | null>(null);
  const inFlightCountRef = useRef(0);

  const showToast = useCallback((msg: string, undo?: UndoState | null) => {
    setSuccessMessage(msg);
    setUndoState(undo ?? null);
    setTimeout(() => {
      setSuccessMessage((curr) => {
        if (curr === msg) {
          setUndoState(null);
          return null;
        }
        return curr;
      });
    }, 5000);
  }, []);

  useEffect(() => {
    if (!lightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxItem(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [lightboxItem]);

  const fetchRequests = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!session?.access_token) return;
      const silent = opts?.silent ?? false;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetch('/api/requests', {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load requests');
        setRequests(data.requests || []);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Error fetching requests');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session]
  );

  useEffect(() => {
    if (session?.access_token) {
      fetchRequests();
    }
  }, [session, fetchRequests]);

  // Optimistic single-item handover or return (zero page flash, zero scroll jump)
  const handleSingleAction = async (item: RequestItem, action: 'handover' | 'return', isCancel = false) => {
    if (!isAdmin) {
      setError('Admin authorization required.');
      return;
    }

    const key = itemKey(item);
    const previousSnapshot = requests;
    inFlightCountRef.current += 1;

    setPendingActionKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setError(null);

    // Apply optimistic state immediately
    setRequests((prev) => {
      if (action === 'handover') {
        return prev.map((r) =>
          itemKey(r) === key
            ? { ...r, status: 'OUT', requestStatus: 'checked_out' }
            : r
        );
      }
      return prev.filter((r) => itemKey(r) !== key);
    });

    setSelectedKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });

    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          category: item.category,
          rowIndex: item.rowIndex,
          assetId: item.id,
          action,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) await logout();
        if (res.status === 409) fetchRequests({ silent: true });
        throw new Error(data.error || 'Failed to update request');
      }

      if (action === 'handover') {
        showToast(`Handed over: ${item.name}`, { item, action });
      } else if (isCancel) {
        showToast(`Cancelled: ${item.name}`, { item, action });
      } else {
        showToast(`Checked IN: ${item.name}`, { item, action });
      }
    } catch (err: unknown) {
      // Revert only on error
      setRequests(previousSnapshot);
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      setPendingActionKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  // Undo last single-row action
  const handleUndo = async () => {
    if (!undoState || !isAdmin) return;
    const { item } = undoState;
    const key = itemKey(item);
    setUndoState(null);
    setSuccessMessage(null);

    // Restore item optimistically
    setRequests((prev) => {
      const exists = prev.some((r) => itemKey(r) === key);
      if (exists) {
        return prev.map((r) => (itemKey(r) === key ? item : r));
      }
      return [item, ...prev];
    });

    try {
      const res = await fetch(`/api/assets/${item.category}/${item.rowIndex}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          expectedId: item.id,
          status: item.status === 'OUT' ? 'OUT' : 'IN',
          reqBy: item.reqBy || '',
          reqQty: item.reqQty || 0,
        }),
      });
      if (!res.ok) throw new Error('Failed to undo');
      showToast(`Restored ${item.name}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Undo failed');
      fetchRequests({ silent: true });
    }
  };

  // Optimistic batch handover or return
  const handleBatchAction = async (targetItems: RequestItem[], action: 'handover' | 'return') => {
    if (!isAdmin || targetItems.length === 0) return;

    const targetKeySet = new Set(targetItems.map(itemKey));
    const previousSnapshot = requests;

    setBatchLoading(true);
    setError(null);

    // Optimistic update immediately
    setRequests((prev) => {
      if (action === 'handover') {
        return prev.map((r) =>
          targetKeySet.has(itemKey(r))
            ? { ...r, status: 'OUT', requestStatus: 'checked_out' }
            : r
        );
      }
      return prev.filter((r) => !targetKeySet.has(itemKey(r)));
    });

    setSelectedKeys((prev) => {
      const next = new Set(prev);
      targetKeySet.forEach((k) => next.delete(k));
      return next;
    });

    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          items: targetItems.map((i) => ({ category: i.category, rowIndex: i.rowIndex, assetId: i.id })),
          action,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) await logout();
        if (res.status === 409) fetchRequests({ silent: true });
        throw new Error(data.error || 'Failed to update requests in batch');
      }

      showToast(
        data.message ||
          (action === 'handover'
            ? `Handed over ${targetItems.length} items → OUT.`
            : `Checked IN ${targetItems.length} returned items.`)
      );

      // Silent sync so totals/sheet values stay fresh without blanking the page
      if (inFlightCountRef.current === 0) {
        fetchRequests({ silent: true });
      }
    } catch (err: unknown) {
      setRequests(previousSnapshot);
      setError(err instanceof Error ? err.message : 'Batch action failed');
    } finally {
      setBatchLoading(false);
    }
  };

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleBundleSelection = (bundleItems: RequestItem[]) => {
    const keys = bundleItems.map(itemKey);
    const allSelected = keys.length > 0 && keys.every((k) => selectedKeys.has(k));

    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        keys.forEach((k) => next.delete(k));
      } else {
        keys.forEach((k) => next.add(k));
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = (itemsToToggle: RequestItem[]) => {
    const keys = itemsToToggle.map(itemKey);
    const allSelected = keys.length > 0 && keys.every((k) => selectedKeys.has(k));
    setSelectedKeys(allSelected ? new Set() : new Set(keys));
  };

  const toggleGroupCollapse = (groupKey: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  };

  // Filtered list
  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (categoryFilter !== 'All' && r.category !== categoryFilter) return false;

      const matchesFilter =
        filter === 'all'
          ? true
          : filter === 'pending'
          ? r.requestStatus === 'pending_handover'
          : r.requestStatus === 'checked_out';

      const matchesSearch =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        (r.reqBy && r.reqBy.toLowerCase().includes(q)) ||
        r.category.toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });
  }, [requests, filter, categoryFilter, searchQuery]);

  // Group filtered requests by Event / Requester bundle
  const bundles = useMemo<RequestBundle[]>(() => {
    const map = new Map<string, RequestBundle>();

    for (const item of filteredRequests) {
      const rawReqBy = (item.reqBy || '').trim();
      const groupKey = normalizeReqByKey(rawReqBy) || '__direct__';

      let existing = map.get(groupKey);
      if (!existing) {
        existing = {
          groupKey,
          rawReqBy,
          parsed: parseReqBy(rawReqBy),
          items: [],
          pendingItems: [],
          outItems: [],
          totalUnits: 0,
        };
        map.set(groupKey, existing);
      }

      existing.items.push(item);
      if (item.requestStatus === 'pending_handover') existing.pendingItems.push(item);
      if (item.requestStatus === 'checked_out') existing.outItems.push(item);
      existing.totalUnits += item.reqQty || 1;
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.groupKey === '__direct__') return 1;
      if (b.groupKey === '__direct__') return -1;
      return a.parsed.eventName.localeCompare(b.parsed.eventName);
    });
  }, [filteredRequests]);

  const pendingByCategory = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.requestStatus === 'pending_handover' &&
          (categoryFilter === 'All' || r.category === categoryFilter)
      ),
    [requests, categoryFilter]
  );
  const outByCategory = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.requestStatus === 'checked_out' &&
          (categoryFilter === 'All' || r.category === categoryFilter)
      ),
    [requests, categoryFilter]
  );

  const pendingCount = useMemo(
    () => requests.filter((r) => r.requestStatus === 'pending_handover').length,
    [requests]
  );
  const checkedOutCount = useMemo(
    () => requests.filter((r) => r.requestStatus === 'checked_out').length,
    [requests]
  );

  const selectedItemsList = useMemo(
    () => requests.filter((r) => selectedKeys.has(itemKey(r))),
    [requests, selectedKeys]
  );

  const lightboxThumb = lightboxItem ? getThumbnailUrl(lightboxItem.image, 'lg') : null;
  const lightboxDriveUrl = lightboxItem ? getDriveViewUrl(lightboxItem.image) : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6F8] select-none">
      <Navbar user={user} role={role} onLogout={logout} />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Header */}
        <div className="border-b border-slate-200 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Requests &amp; Returns
            </h1>

            {isAdmin && (
              <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                {filter === 'pending' && pendingByCategory.length > 0 && (
                  <button
                    type="button"
                    disabled={batchLoading || loading}
                    onClick={() => handleBatchAction(pendingByCategory, 'handover')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#037EF3] hover:bg-[#0266C5] text-white text-xs font-bold transition shadow-2xs active:scale-95 disabled:opacity-50"
                  >
                    {batchLoading ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" />
                    )}
                    <span>
                      Hand Over All ({pendingByCategory.length})
                    </span>
                  </button>
                )}

                {filter === 'out' && outByCategory.length > 0 && (
                  <button
                    type="button"
                    disabled={batchLoading || loading}
                    onClick={() => handleBatchAction(outByCategory, 'return')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-2xs active:scale-95 disabled:opacity-50"
                  >
                    {batchLoading ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>
                      Check All In ({outByCategory.length})
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fetchRequests({ silent: requests.length > 0 })}
                  disabled={loading || refreshing}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-bold text-[#1E252B] hover:bg-slate-50 active:scale-95 transition shadow-2xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin text-[#037EF3]' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Floating Success Toast (With 5s Undo for single-item actions) */}
        {successMessage && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 max-w-md w-11/12 animate-in fade-in-0 slide-in-from-top-4 duration-200">
            <div className="p-3 rounded-xl bg-[#1E252B] text-white shadow-xl border border-slate-800 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#00C16E] shrink-0" />
                <span className="font-medium text-slate-100 truncate">{successMessage}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {undoState && (
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] transition"
                  >
                    Undo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSuccessMessage(null);
                    setUndoState(null);
                  }}
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Unauthenticated / Unauthorized Public View */}
        {!isAdmin && !authLoading && (
          <div className="max-w-sm mx-auto my-12 text-center bg-white p-7 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#037ef3] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Admin Access Required
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Sign in as an Asset Holder or LCVP.
              </p>
            </div>
            <div className="flex gap-2 justify-center">
              <Link
                href="/login"
                className="px-4 py-2 rounded-lg bg-[#037ef3] text-white text-xs font-bold hover:bg-[#0263c2] transition"
              >
                Sign In
              </Link>
              <Link
                href="/"
                className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
              >
                Assets
              </Link>
            </div>
          </div>
        )}

        {/* Admin Content */}
        {isAdmin && (
          <>
            {/* Filter Tabs & Search Bar */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              {/* Tabs */}
              <div className="inline-flex p-1 bg-white border border-slate-200 rounded-xl shadow-2xs gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => {
                    setFilter('pending');
                    setSelectedKeys(new Set());
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                    filter === 'pending'
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                      filter === 'pending' ? 'bg-black/15 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {pendingCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFilter('out');
                    setSelectedKeys(new Set());
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                    filter === 'out'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Checked Out</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                      filter === 'out' ? 'bg-black/15 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {checkedOutCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFilter('all');
                    setSelectedKeys(new Set());
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                    filter === 'all'
                      ? 'bg-[#037ef3] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  All ({requests.length})
                </button>
              </div>

              {/* Search + Select All Filtered */}
              <div className="flex items-center gap-2">
                {filteredRequests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleSelectAllFiltered(filteredRequests)}
                    className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg text-xs font-semibold text-slate-700 whitespace-nowrap transition shadow-2xs"
                  >
                    {filteredRequests.every((r) => selectedKeys.has(itemKey(r)))
                      ? 'Deselect all'
                      : `Select all (${filteredRequests.length})`}
                  </button>
                )}

                <div className="relative flex-1 sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by item, event, requester..."
                    className="w-full pl-8 pr-7 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#037EF3]/20 focus:border-[#037EF3]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Category Scope Filter Bar (Helps Asset Holders manage their assigned category) */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(['All', 'Stationary', 'Decoration', 'General'] as const).map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(cat);
                      setSelectedKeys(new Set());
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition whitespace-nowrap ${
                      active
                        ? 'bg-[#037EF3] text-white border-[#037EF3]'
                        : 'bg-white text-[#52565E] border-slate-200 hover:bg-slate-50 hover:text-[#1E252B]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            {/* Grouped Bundles List */}
            {loading && requests.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-12 text-center shadow-2xs">
                <RefreshCw className="w-6 h-6 text-[#037ef3] animate-spin mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-600">Loading requests queue...</p>
              </div>
            ) : bundles.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center shadow-2xs">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto mb-2" />
                <h3 className="text-sm font-bold text-slate-800">
                  {searchQuery
                    ? 'No matches'
                    : filter === 'pending'
                    ? 'No pending handovers'
                    : filter === 'out'
                    ? 'Nothing checked out'
                    : 'No requests'}
                </h3>
              </div>
            ) : (
              <div className="space-y-4 pb-20">
                {bundles.map((bundle) => {
                  const isCollapsed = collapsedGroups.has(bundle.groupKey);
                  const bundleKeys = bundle.items.map(itemKey);
                  const selectedInBundle = bundle.items.filter((i) => selectedKeys.has(itemKey(i)));
                  const allInBundleSelected =
                    bundleKeys.length > 0 && selectedInBundle.length === bundleKeys.length;
                  const someInBundleSelected =
                    selectedInBundle.length > 0 && selectedInBundle.length < bundleKeys.length;

                  const actionPool = selectedInBundle.length > 0 ? selectedInBundle : bundle.items;
                  const targetPending = actionPool.filter((i) => i.requestStatus === 'pending_handover');
                  const targetOut = actionPool.filter((i) => i.requestStatus === 'checked_out');

                  return (
                    <section
                      key={bundle.groupKey}
                      className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs"
                    >
                      {/* Bundle Header */}
                      <div className="bg-slate-50/90 border-b border-slate-200 px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={allInBundleSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someInBundleSelected;
                            }}
                            onChange={() => toggleBundleSelection(bundle.items)}
                            className="mt-0.5 sm:mt-0 w-4 h-4 rounded text-[#037ef3] focus:ring-[#037ef3] border-slate-300 cursor-pointer shrink-0"
                            title="Select all items in this group"
                          />

                          <button
                            type="button"
                            onClick={() => toggleGroupCollapse(bundle.groupKey)}
                            className="p-0.5 text-slate-400 hover:text-slate-700 rounded transition shrink-0"
                            title={isCollapsed ? 'Expand items' : 'Collapse items'}
                          >
                            {isCollapsed ? (
                              <ChevronRight className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>

                          <div
                            onClick={() => toggleGroupCollapse(bundle.groupKey)}
                            className="min-w-0 cursor-pointer"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <Calendar className="w-3.5 h-3.5 text-[#037ef3] shrink-0" />
                              <h2 className="text-sm font-extrabold text-slate-900 truncate">
                                {bundle.parsed.eventName}
                              </h2>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                <User className="w-3 h-3 text-slate-400" />
                                {bundle.parsed.requester}
                                {bundle.parsed.func ? ` · ${bundle.parsed.func}` : ''}
                              </span>
                              <span className="text-slate-300">•</span>
                              <span>
                                <strong className="text-slate-700">{bundle.items.length}</strong>{' '}
                                {bundle.items.length === 1 ? 'item' : 'items'} ({bundle.totalUnits} units)
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* 1-Click Bundle Resolve Buttons */}
                        <div className="flex items-center gap-2 pl-7 sm:pl-0 shrink-0">
                          {targetPending.length > 0 && (
                            <button
                              type="button"
                              disabled={batchLoading}
                              onClick={() => handleBatchAction(targetPending, 'handover')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#037ef3] hover:bg-[#0263c2] active:scale-95 text-white text-xs font-bold transition shadow-2xs disabled:opacity-50"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                              <span>
                                {selectedInBundle.length > 0
                                  ? `Hand Over (${targetPending.length})`
                                  : `Hand Over All (${targetPending.length})`}
                              </span>
                            </button>
                          )}

                          {targetOut.length > 0 && (
                            <button
                              type="button"
                              disabled={batchLoading}
                              onClick={() => handleBatchAction(targetOut, 'return')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold transition shadow-2xs disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>
                                {selectedInBundle.length > 0
                                  ? `Check In (${targetOut.length})`
                                  : `Check All In (${targetOut.length})`}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Compact Visual Checklist Rows */}
                      {!isCollapsed && (
                        <ul className="divide-y divide-slate-100">
                          {bundle.items.map((item) => {
                            const key = itemKey(item);
                            const isSelected = selectedKeys.has(key);
                            const isPending = item.requestStatus === 'pending_handover';
                            const isOut = item.requestStatus === 'checked_out';
                            const isBusy = pendingActionKeys.has(key) || batchLoading;
                            const thumbUrl = getThumbnailUrl(item.image, 'sm');

                            return (
                              <li
                                key={key}
                                onClick={() => toggleKey(key)}
                                className={`px-3.5 sm:px-4 py-2.5 flex items-center gap-3 transition cursor-pointer ${
                                  isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                                }`}
                              >
                                {/* Always-on Checkbox */}
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleKey(key);
                                  }}
                                  className="w-4 h-4 rounded text-[#037ef3] focus:ring-[#037ef3] border-slate-300 cursor-pointer shrink-0"
                                />

                                {/* Item Thumbnail (Click to enlarge) */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (thumbUrl) setLightboxItem(item);
                                  }}
                                  disabled={!thumbUrl}
                                  className={`relative w-12 h-12 rounded-lg border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center bg-slate-100 group ${
                                    thumbUrl ? 'hover:border-[#037ef3] cursor-zoom-in' : 'cursor-default'
                                  }`}
                                  title={thumbUrl ? 'Click to preview image' : 'No image available'}
                                >
                                  {thumbUrl ? (
                                    <>
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={thumbUrl}
                                        alt={item.name}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover group-hover:scale-105 transition"
                                        onError={(e) => {
                                          (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                      />
                                      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition flex items-center justify-center opacity-0 group-hover:opacity-100">
                                        <Maximize2 className="w-3.5 h-3.5 text-white drop-shadow" />
                                      </span>
                                    </>
                                  ) : (
                                    <Package className="w-5 h-5 text-slate-300" />
                                  )}
                                </button>

                                {/* Name + Metadata */}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                      {item.name}
                                    </p>
                                    {filter === 'all' && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold shrink-0">
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full ${
                                            isPending
                                              ? 'bg-amber-500 animate-pulse'
                                              : isOut
                                              ? 'bg-rose-500'
                                              : 'bg-emerald-500'
                                          }`}
                                        />
                                        <span
                                          className={
                                            isPending
                                              ? 'text-amber-700'
                                              : isOut
                                              ? 'text-rose-700'
                                              : 'text-emerald-700'
                                          }
                                        >
                                          {isPending ? 'Pending' : 'Out'}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                    <span className="font-mono font-semibold text-slate-600">{item.id || '—'}</span>
                                    <span className="mx-1.5 text-slate-300">·</span>
                                    <span>{item.category}</span>
                                    <span className="hidden sm:inline">
                                      <span className="mx-1.5 text-slate-300">·</span>
                                      <span>Stock: {item.totalQty}</span>
                                    </span>
                                  </p>
                                </div>

                                {/* Quantity */}
                                <div className="shrink-0 text-right px-1 sm:px-2">
                                  <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                                    × {item.reqQty || 1}
                                  </span>
                                  <span className="block text-[10px] text-slate-400 font-medium leading-none">
                                    {item.unit || 'units'}
                                  </span>
                                </div>

                                {/* 1-Click Quick Row Action */}
                                <div
                                  className="shrink-0 flex items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {isPending ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleSingleAction(item, 'handover')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#037ef3]/10 hover:bg-[#037ef3] text-[#037ef3] hover:text-white border border-[#037ef3]/30 text-xs font-bold transition active:scale-95 disabled:opacity-50 cursor-pointer"
                                        title="Hand over item and mark OUT"
                                      >
                                        <span>Out</span>
                                        <ArrowRight className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleSingleAction(item, 'return', true)}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition disabled:opacity-50"
                                        title="Cancel & clear this request"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleSingleAction(item, 'return')}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 text-xs font-bold transition active:scale-95 disabled:opacity-50 cursor-pointer"
                                      title="Mark item returned (IN)"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>In</span>
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            )}

            {/* Floating Multi-Select Batch Bar */}
            {isAdmin && selectedItemsList.length > 0 && (
              <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-xl w-11/12 animate-in fade-in-0 slide-in-from-bottom-4 duration-200">
                <div className="bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-md bg-[#037ef3] text-white text-xs font-bold flex items-center justify-center">
                      {selectedItemsList.length}
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      {selectedItemsList.length}{' '}
                      {selectedItemsList.length === 1 ? 'item' : 'items'} selected
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSelectAllFiltered(filteredRequests)}
                      className="text-[11px] font-semibold text-[#037ef3] hover:underline ml-1"
                    >
                      {filteredRequests.every((r) => selectedKeys.has(itemKey(r)))
                        ? 'Deselect all'
                        : 'Select all'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      disabled={batchLoading}
                      onClick={() => handleBatchAction(selectedItemsList, 'return')}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition active:scale-95 disabled:opacity-50"
                    >
                      {batchLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                      <span>In</span>
                    </button>

                    <button
                      type="button"
                      disabled={batchLoading}
                      onClick={() => handleBatchAction(selectedItemsList, 'handover')}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition active:scale-95 disabled:opacity-50"
                    >
                      {batchLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                      <span>Out</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedKeys(new Set())}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                      title="Clear selection"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Image Preview Lightbox Modal */}
      {lightboxItem && lightboxThumb && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{lightboxItem.name}</h3>
                <p className="text-[11px] text-slate-500">
                  {lightboxItem.id} · {lightboxItem.category} · Qty: {lightboxItem.reqQty || 1}{' '}
                  {lightboxItem.unit || 'units'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-100 flex items-center justify-center p-4 max-h-[65vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxThumb}
                alt={lightboxItem.name}
                referrerPolicy="no-referrer"
                className="max-h-[55vh] w-auto object-contain rounded-lg"
              />
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500 truncate">
                {lightboxItem.reqBy || 'Direct Checkout'}
              </span>
              {lightboxDriveUrl && (
                <a
                  href={lightboxDriveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#037ef3] hover:underline shrink-0"
                >
                  <span>Open Original</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

function RequestsPageWithParams() {
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab');
  const initialFilter: 'pending' | 'out' | 'all' =
    tab === 'out' || tab === 'all' || tab === 'pending' ? tab : 'pending';

  return <RequestsPageContent key={initialFilter} initialFilter={initialFilter} />;
}

export default function RequestsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F5F6F8]" />}>
      <RequestsPageWithParams />
    </Suspense>
  );
}

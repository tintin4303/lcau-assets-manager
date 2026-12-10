'use client';

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import Link from 'next/link';
import {
  Search,
  Plus,
  RefreshCw,
  Edit2,
  Trash2,
  LayoutGrid,
  List,
  Layers,
  CheckCircle2,
  Clock,
  ExternalLink,
  Minus,
  CheckSquare,
  X,
  Package,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  ClipboardList,
  Pencil,
} from 'lucide-react';
import { Asset, AssetCategory, CartItem } from '@/types/asset';
import AssetCard from './AssetCard';
import AssetDetailModal from './AssetDetailModal';
import { getThumbnailUrl, getDriveViewUrl } from '@/lib/image-utils';
import { normalizeReqByKey } from '@/lib/requester-utils';

type ViewMode = 'grid' | 'list';
type SortKey = 'id' | 'name' | 'totalQty' | 'remainingQty' | 'status';
type SortDir = 'asc' | 'desc';

interface AssetTableProps {
  assets: Asset[];
  loading: boolean;
  isAdmin: boolean;
  onRefresh: () => void;
  onAddClick: () => void;
  onEditClick: (asset: Asset) => void;
  onDeleteClick: (asset: Asset) => void;
  onStatusToggle: (asset: Asset) => void;
  onBatchStatusUpdate?: (items: Array<{ category: AssetCategory; rowIndex: number; assetId?: string }>, status: 'IN' | 'OUT') => Promise<void>;
  onBatchDelete?: (items: Array<{ category: AssetCategory; rowIndex: number; assetId?: string }>) => Promise<void>;
  cartItems?: CartItem[];
  onAddToCart?: (asset: Asset) => void;
  onUpdateCartQty?: (category: string, rowIndex: number, qty: number) => void;
  onRemoveCartItem?: (category: string, rowIndex: number) => void;
  onOpenCart?: () => void;
  activeRequesterKey?: string;
  myPendingCount?: number;
  onOpenManageRequest?: (reqBy?: string) => void;
  togglingId: string | null;
}

export default function AssetTable({
  assets,
  loading,
  isAdmin,
  onRefresh,
  onAddClick,
  onEditClick,
  onDeleteClick,
  onStatusToggle,
  onBatchStatusUpdate,
  onBatchDelete,
  cartItems = [],
  onAddToCart,
  onUpdateCartQty,
  onRemoveCartItem,
  onOpenCart,
  activeRequesterKey,
  myPendingCount = 0,
  onOpenManageRequest,
  togglingId,
}: AssetTableProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | AssetCategory>('All');
  const [availableOnly, setAvailableOnly] = useState(false);
  // Default: grid for public, list for admin (persisted in localStorage)
  const [viewMode, setViewMode] = useState<ViewMode>(isAdmin ? 'list' : 'grid');
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [batchLoading, setBatchLoading] = useState(false);
  const [detailAsset, setDetailAsset] = useState<Asset | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [lightboxViewUrl, setLightboxViewUrl] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('lcau_asset_view_mode');
      if (saved === 'grid' || saved === 'list') {
        setViewMode(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSetViewMode = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('lcau_asset_view_mode', mode);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxSrc(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [lightboxSrc]);

  const handleSort = useCallback((key: SortKey) => {
    setSortKey((prevKey) => {
      if (prevKey === key) {
        setSortDir((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
        return key;
      }
      setSortDir('asc');
      return key;
    });
  }, []);

  // Keep detail modal asset in sync with latest assets array (e.g. on status toggle)
  const activeDetailAsset = useMemo(() => {
    if (!detailAsset) return null;
    return (
      assets.find(
        (a) => a.category === detailAsset.category && a.rowIndex === detailAsset.rowIndex
      ) || detailAsset
    );
  }, [detailAsset, assets]);

  const filteredAssets = useMemo(() => {
    const list = assets.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (availableOnly) {
        const isAvailable = item.status === 'IN' && !item.reqBy?.trim();
        if (!isAvailable) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        if (
          !item.id.toLowerCase().includes(q) &&
          !item.name.toLowerCase().includes(q) &&
          !item.reqBy.toLowerCase().includes(q)
        ) return false;
      }
      return true;
    });

    if (!sortKey) return list;

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'id') {
        cmp = (a.id || '').localeCompare(b.id || '', undefined, { numeric: true });
      } else if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name);
      } else if (sortKey === 'totalQty') {
        const aNum = typeof a.totalQty === 'number' ? a.totalQty : parseInt(String(a.totalQty), 10) || 0;
        const bNum = typeof b.totalQty === 'number' ? b.totalQty : parseInt(String(b.totalQty), 10) || 0;
        cmp = aNum - bNum;
      } else if (sortKey === 'remainingQty') {
        const aNum = typeof a.remainingQty === 'number' ? a.remainingQty : parseInt(String(a.remainingQty), 10) || 0;
        const bNum = typeof b.remainingQty === 'number' ? b.remainingQty : parseInt(String(b.remainingQty), 10) || 0;
        cmp = aNum - bNum;
      } else if (sortKey === 'status') {
        const rank = (x: Asset) => (x.status === 'OUT' ? 2 : x.reqBy?.trim() ? 1 : 0);
        cmp = rank(a) - rank(b);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [assets, selectedCategory, availableOnly, searchTerm, sortKey, sortDir]);

  const toggleSelectKey = useCallback((key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedKeys((prev) => {
      if (prev.size === filteredAssets.length) {
        return new Set();
      }
      return new Set(filteredAssets.map((a) => `${a.category}-${a.rowIndex}`));
    });
  }, [filteredAssets]);

  const handleBatchStatus = async (status: 'IN' | 'OUT') => {
    if (!onBatchStatusUpdate || selectedKeys.size === 0) return;
    const targetItems = filteredAssets
      .filter((a) => selectedKeys.has(`${a.category}-${a.rowIndex}`))
      .map((a) => ({ category: a.category, rowIndex: a.rowIndex, assetId: a.id }));

    if (targetItems.length === 0) return;

    setBatchLoading(true);
    try {
      await onBatchStatusUpdate(targetItems, status);
      setSelectedKeys(new Set());
      setIsSelectMode(false);
    } catch {
      // handled in parent
    } finally {
      setBatchLoading(false);
    }
  };

  const handleBatchDelete = async () => {
    if (!onBatchDelete || selectedKeys.size === 0) return;
    const count = selectedKeys.size;
    const confirmed = window.confirm(
      `Are you sure you want to delete ${count} selected ${count === 1 ? 'item' : 'items'} from Google Sheets? This action cannot be undone.`
    );
    if (!confirmed) return;

    const targetItems = filteredAssets
      .filter((a) => selectedKeys.has(`${a.category}-${a.rowIndex}`))
      .map((a) => ({ category: a.category, rowIndex: a.rowIndex, assetId: a.id }));

    if (targetItems.length === 0) return;

    setBatchLoading(true);
    try {
      await onBatchDelete(targetItems);
      setSelectedKeys(new Set());
      setIsSelectMode(false);
    } catch {
      // handled in parent
    } finally {
      setBatchLoading(false);
    }
  };

  const counts = useMemo(() => {
    let totalUnits = 0;
    let availableUnits = 0;
    let pendingUnits = 0;

    assets.forEach((a) => {
      if (typeof a.totalQty === 'number') {
        totalUnits += a.totalQty;
      }
      if (typeof a.remainingQty === 'number') {
        availableUnits += a.remainingQty;
      }
      if (a.status === 'IN' && a.reqBy?.trim() && a.reqQty > 0) {
        pendingUnits += a.reqQty;
      }
    });

    return {
      total: assets.length,
      totalUnits,
      availableUnits,
      pendingUnits,
      inCount: assets.filter((a) => a.status === 'IN' && !a.reqBy?.trim()).length,
      pendingCount: assets.filter((a) => a.status === 'IN' && !!a.reqBy?.trim()).length,
      outCount: assets.filter((a) => a.status === 'OUT').length,
      Stationary: assets.filter((a) => a.category === 'Stationary').length,
      Decoration: assets.filter((a) => a.category === 'Decoration').length,
      General: assets.filter((a) => a.category === 'General').length,
    };
  }, [assets]);

  const categoryOptions: Array<{ value: 'All' | AssetCategory; label: string; badge: number }> = useMemo(() => [
    { value: 'All', label: 'All Categories', badge: counts.total },
    { value: 'Stationary', label: 'Stationary', badge: counts.Stationary },
    { value: 'Decoration', label: 'Decoration', badge: counts.Decoration },
    { value: 'General', label: 'General', badge: counts.General },
  ], [counts]);

  const openLightbox = useCallback((raw: string) => {
    const thumb = getThumbnailUrl(raw, 'lg');
    const view = getDriveViewUrl(raw);
    if (thumb) {
      setLightboxSrc(thumb);
      setLightboxViewUrl(view);
    }
  }, []);

  return (
    <div className="space-y-5">
      {/* Summary Cards (Read-only inventory stats; Pending & Checked Out jump to /requests) */}
      {isAdmin && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Assets</span>
              <Layers className="w-3.5 h-3.5 text-slate-300" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{counts.total}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{counts.totalUnits.toLocaleString()} units</p>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">In Stock</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <p className="text-2xl font-bold text-emerald-600">{counts.inCount}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{counts.availableUnits.toLocaleString()} units</p>
          </div>

          <Link
            href="/requests?tab=pending"
            className="group block text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#037EF3]/50 transition"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-slate-500 group-hover:text-[#037EF3] uppercase tracking-wider transition">
                Pending
              </span>
              <div className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#037EF3] transition" />
              </div>
            </div>
            <p className="text-2xl font-bold text-amber-600">{counts.pendingCount}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{counts.pendingUnits} units · View requests</p>
          </Link>

          <Link
            href="/requests?tab=out"
            className="group block text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#037EF3]/50 transition"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-slate-500 group-hover:text-[#037EF3] uppercase tracking-wider transition">
                Checked Out
              </span>
              <div className="flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-rose-500" />
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#037EF3] transition" />
              </div>
            </div>
            <p className="text-2xl font-bold text-rose-600">{counts.outCount}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Items out · Manage returns</p>
          </Link>
        </div>
      )}

      {/* Controls Bar */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* 1-Click Category Tabs (aiesec.org underline style) */}
        <div
          role="tablist"
          aria-label="Asset categories"
          className="px-3 sm:px-4 border-b border-slate-200 flex items-center gap-1 overflow-x-auto bg-white"
        >
          {categoryOptions.map((opt) => {
            const active = selectedCategory === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(opt.value)}
                className={`relative py-3 px-3 text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 ${
                  active
                    ? 'text-[#037EF3]'
                    : 'text-[#52565E] hover:text-[#1E252B]'
                }`}
              >
                <span>{opt.value === 'All' ? 'All' : opt.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                    active ? 'bg-[#EBF5FF] text-[#037EF3]' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {opt.badge}
                </span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-1 right-1 h-[2.5px] bg-[#037EF3]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="p-3 sm:p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
          {/* Search */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={isAdmin ? 'Search ID, name, or requester...' : 'Search assets...'}
              className="w-full pl-8 pr-8 py-1.5 text-xs bg-slate-50/50 hover:bg-white focus:bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#037EF3]/20 focus:border-[#037EF3] transition placeholder:text-slate-400"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filters & Actions */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
            {/* Requester "My Request" / "Edit Request" Button */}
            {!isAdmin && onOpenManageRequest && counts.pendingCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenManageRequest()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition whitespace-nowrap shrink-0 ${
                  myPendingCount > 0
                    ? 'bg-[#EBF5FF] text-[#037EF3] border-[#037EF3]/30 hover:bg-[#037EF3] hover:text-white'
                    : 'bg-white text-[#52565E] border-slate-200 hover:bg-slate-50'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>
                  {myPendingCount > 0 ? `My Request (${myPendingCount})` : 'Edit Request'}
                </span>
              </button>
            )}

            {/* Quick "Available Only" Toggle */}
            <button
              type="button"
              onClick={() => setAvailableOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition whitespace-nowrap shrink-0 ${
                availableOnly
                  ? 'bg-[#00C16E] text-white border-[#00C16E]'
                  : 'bg-white text-[#52565E] border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  availableOnly ? 'bg-white' : 'bg-[#00C16E]'
                }`}
              />
              <span>Available Only ({counts.inCount})</span>
            </button>

            {/* View toggle */}
            <div className="flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200/60 shrink-0">
              <button
                onClick={() => handleSetViewMode('grid')}
                className={`p-1.5 rounded-md transition ${
                  viewMode === 'grid'
                    ? 'bg-white shadow-2xs text-[#037EF3]'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Grid view"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleSetViewMode('list')}
                className={`p-1.5 rounded-md transition ${
                  viewMode === 'list'
                    ? 'bg-white shadow-2xs text-[#037EF3]'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="List view"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Refresh */}
            <button
              onClick={onRefresh}
              disabled={loading}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition disabled:opacity-50 shadow-2xs shrink-0"
              title="Refresh data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Admin Controls */}
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !isSelectMode;
                    setIsSelectMode(next);
                    if (!next) setSelectedKeys(new Set());
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition shadow-2xs whitespace-nowrap shrink-0 ${
                    isSelectMode
                      ? 'bg-[#037ef3] text-white border-[#037ef3]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                  title="Toggle multiselect mode for batch actions"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>{isSelectMode ? 'Exit Select' : 'Select'}</span>
                </button>

                {isSelectMode && filteredAssets.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition shadow-2xs whitespace-nowrap shrink-0"
                  >
                    <span>
                      {selectedKeys.size === filteredAssets.length
                        ? 'Deselect All'
                        : `Select All (${filteredAssets.length})`}
                    </span>
                  </button>
                )}

                <button
                  onClick={onAddClick}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#037ef3] text-white hover:bg-[#0263c2] transition shadow-2xs whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Asset</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Grid View */}
        {viewMode === 'grid' && (
          <div className="p-4">
            {loading && assets.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
                <RefreshCw className="w-6 h-6 animate-spin text-[#037ef3]" />
              </div>
            ) : filteredAssets.length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-sm font-semibold text-slate-700">No assets found</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                {filteredAssets.map((asset) => {
                  const key = `${asset.category}-${asset.rowIndex}`;
                  const cartItem = cartItems.find(
                    (c) => c.asset.category === asset.category && c.asset.rowIndex === asset.rowIndex
                  );
                  return (
                    <AssetCard
                      key={key}
                      asset={asset}
                      isAdmin={isAdmin}
                      onEditClick={onEditClick}
                      onDeleteClick={onDeleteClick}
                      onStatusToggle={onStatusToggle}
                      onDetailClick={(a) => setDetailAsset(a)}
                      onAddToCart={onAddToCart}
                      onUpdateCartQty={onUpdateCartQty}
                      onRemoveCartItem={onRemoveCartItem}
                      isInCart={!!cartItem}
                      cartQty={cartItem?.reqQty || 0}
                      onImageClick={openLightbox}
                      isTogglingStatus={togglingId === key}
                      isSelectMode={isSelectMode}
                      isSelected={selectedKeys.has(key)}
                      onToggleSelect={() => toggleSelectKey(key)}
                      activeRequesterKey={activeRequesterKey}
                      onManagePendingRequest={(reqBy) => onOpenManageRequest?.(reqBy)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* List View */}
        {viewMode === 'list' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                  {isAdmin && isSelectMode && (
                    <th className="py-2.5 px-3 text-center w-10">
                      <input
                        type="checkbox"
                        checked={filteredAssets.length > 0 && selectedKeys.size === filteredAssets.length}
                        onChange={toggleSelectAll}
                        className="w-4 h-4 rounded text-[#037ef3] focus:ring-[#037ef3] border-slate-300 cursor-pointer"
                        title={selectedKeys.size === filteredAssets.length ? 'Deselect all' : 'Select all'}
                      />
                    </th>
                  )}
                  <th
                    className="py-2.5 px-4 cursor-pointer hover:text-[#037EF3] select-none"
                    aria-sort={sortKey === 'id' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    onClick={() => handleSort('id')}
                  >
                    <span className="inline-flex items-center gap-1">
                      Asset ID
                      {sortKey === 'id' ? (
                        sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#037EF3]" /> : <ArrowDown className="w-3 h-3 text-[#037EF3]" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300" />
                      )}
                    </span>
                  </th>
                  <th className="py-2.5 px-3">Category</th>
                  <th
                    className="py-2.5 px-4 cursor-pointer hover:text-[#037EF3] select-none"
                    aria-sort={sortKey === 'name' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    onClick={() => handleSort('name')}
                  >
                    <span className="inline-flex items-center gap-1">
                      Asset Name
                      {sortKey === 'name' ? (
                        sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#037EF3]" /> : <ArrowDown className="w-3 h-3 text-[#037EF3]" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300" />
                      )}
                    </span>
                  </th>
                  <th
                    className="py-2.5 px-3 text-center cursor-pointer hover:text-[#037EF3] select-none"
                    aria-sort={sortKey === 'totalQty' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    onClick={() => handleSort('totalQty')}
                  >
                    <span className="inline-flex items-center justify-center gap-1">
                      Total
                      {sortKey === 'totalQty' && (
                        sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#037EF3]" /> : <ArrowDown className="w-3 h-3 text-[#037EF3]" />
                      )}
                    </span>
                  </th>
                  <th
                    className="py-2.5 px-3 text-center cursor-pointer hover:text-[#037EF3] select-none"
                    aria-sort={sortKey === 'remainingQty' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    onClick={() => handleSort('remainingQty')}
                  >
                    <span className="inline-flex items-center justify-center gap-1">
                      Remaining
                      {sortKey === 'remainingQty' && (
                        sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#037EF3]" /> : <ArrowDown className="w-3 h-3 text-[#037EF3]" />
                      )}
                    </span>
                  </th>
                  <th className="py-2.5 px-3">Unit</th>
                  <th className="py-2.5 px-3 text-center">Image</th>
                  <th
                    className="py-2.5 px-4 text-center cursor-pointer hover:text-[#037EF3] select-none"
                    aria-sort={sortKey === 'status' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    onClick={() => handleSort('status')}
                  >
                    <span className="inline-flex items-center justify-center gap-1">
                      Status
                      {sortKey === 'status' && (
                        sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#037EF3]" /> : <ArrowDown className="w-3 h-3 text-[#037EF3]" />
                      )}
                    </span>
                  </th>
                  <th className="py-2.5 px-4">Requested By</th>
                  <th className="py-2.5 px-3 text-center">Req Qty</th>
                  <th className="py-2.5 px-4 text-right">
                    {isAdmin ? 'Actions' : 'Request'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && assets.length === 0 ? (
                  <tr>
                    <td colSpan={isSelectMode ? 12 : 11} className="py-16 text-center text-slate-400">
                      <RefreshCw className="w-5 h-5 animate-spin text-[#037EF3] mx-auto" />
                    </td>
                  </tr>
                ) : filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={isSelectMode ? 12 : 11} className="py-16 text-center">
                      <p className="text-sm font-semibold text-slate-700">No assets found</p>
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((asset) => {
                    const key = `${asset.category}-${asset.rowIndex}`;
                    const isSelected = selectedKeys.has(key);
                    const isOut = asset.status === 'OUT';
                    const isPending = asset.status === 'IN' && !!asset.reqBy?.trim();
                    const isToggling = togglingId === key;
                    const thumbnailUrl = getThumbnailUrl(asset.image, 'sm');
                    const cartItem = cartItems.find(
                      (c) => c.asset.category === asset.category && c.asset.rowIndex === asset.rowIndex
                    );

                    return (
                      <tr
                        key={key}
                        onClick={() => {
                          if (isSelectMode) toggleSelectKey(key);
                        }}
                        className={`transition group ${
                          isSelected ? 'bg-blue-50/50 hover:bg-blue-50/70' : 'hover:bg-slate-50'
                        } ${isSelectMode ? 'cursor-pointer' : ''}`}
                      >
                        {isAdmin && isSelectMode && (
                          <td className="py-2.5 px-3 text-center w-10" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectKey(key)}
                              className="w-4 h-4 rounded text-[#037ef3] focus:ring-[#037ef3] border-slate-300 cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-800 whitespace-nowrap">
                          {asset.id || '—'}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="text-[10px] font-medium text-slate-500">
                            {asset.category}
                          </span>
                        </td>

                        <td
                          onClick={() => setDetailAsset(asset)}
                          className="py-2.5 px-4 font-semibold text-slate-900 cursor-pointer hover:text-[#037ef3] transition"
                          title="Click to view details"
                        >
                          {asset.name}
                        </td>

                        <td className="py-2.5 px-3 text-center text-slate-600 font-medium">
                          {asset.totalQty}
                        </td>

                        <td className="py-2.5 px-3 text-center font-bold">
                          <span className="text-slate-900">{asset.remainingQty}</span>
                        </td>

                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {asset.unit || '—'}
                        </td>

                        {/* Image cell — thumbnail + open link */}
                        <td className="py-2 px-3 text-center">
                          {thumbnailUrl ? (
                            <button
                              onClick={() => openLightbox(asset.image)}
                              className="inline-block w-9 h-9 rounded-md overflow-hidden border border-slate-200 hover:border-[#037ef3] transition group/img"
                              title="Preview image"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={thumbnailUrl}
                                alt={asset.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover/img:scale-110 transition"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).style.display = 'none';
                                }}
                              />
                            </button>
                          ) : (
                            <span className="text-slate-300 text-xs">—</span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-2.5 px-4 text-center whitespace-nowrap">
                          {isOut ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-600">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block shrink-0" />
                              OUT
                            </span>
                          ) : isPending ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-600">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse inline-block shrink-0" />
                              REQUESTED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0" />
                              IN
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-slate-600 max-w-[180px] truncate" title={asset.reqBy}>
                          {asset.reqBy ? (
                            <span className={isPending ? 'text-amber-800 font-medium' : 'text-slate-700'}>
                              {asset.reqBy}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-center font-medium text-slate-700">
                          {asset.reqQty > 0 ? asset.reqQty : <span className="text-slate-300">0</span>}
                        </td>

                        {/* Actions / Request */}
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {isAdmin ? (
                            <div className="flex items-center justify-end gap-1">
                              {/* Quick status toggle */}
                              <button
                                onClick={() => onStatusToggle(asset)}
                                disabled={isToggling}
                                className={`px-2.5 py-1 text-[10px] font-bold rounded border transition disabled:opacity-50 ${
                                  isOut
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                                    : isPending
                                    ? 'border-[#037ef3]/40 bg-blue-50 text-[#037ef3] hover:bg-[#037ef3] hover:text-white'
                                    : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                                }`}
                                title={
                                  isOut
                                    ? 'Check in returned item (IN)'
                                    : isPending
                                    ? 'Hand over (Mark OUT)'
                                    : 'Mark as OUT'
                                }
                              >
                                {isToggling ? '...' : isOut ? 'Check In' : isPending ? 'Hand Over' : '→ Out'}
                              </button>
                              <button
                                onClick={() => onEditClick(asset)}
                                className="p-1 rounded text-slate-400 hover:text-[#037ef3] hover:bg-blue-50 transition"
                                title="Edit"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => onDeleteClick(asset)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : cartItem ? (
                            <div className="inline-flex items-center bg-[#037ef3] text-white rounded-lg p-0.5 shadow-2xs">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (cartItem.reqQty <= 1) {
                                    onRemoveCartItem?.(asset.category, asset.rowIndex);
                                  } else {
                                    onUpdateCartQty?.(asset.category, asset.rowIndex, cartItem.reqQty - 1);
                                  }
                                }}
                                className="w-5 h-5 flex items-center justify-center rounded hover:bg-black/15 active:bg-black/25 transition text-white"
                                title={cartItem.reqQty <= 1 ? 'Remove from basket' : 'Decrease quantity'}
                              >
                                {cartItem.reqQty <= 1 ? (
                                  <Trash2 className="w-2.5 h-2.5" />
                                ) : (
                                  <Minus className="w-2.5 h-2.5" />
                                )}
                              </button>
                              <span className="min-w-[16px] px-1 text-center text-[11px] font-black select-none leading-none">
                                {cartItem.reqQty}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const isNum = typeof asset.remainingQty === 'number';
                                  const max = isNum && (asset.remainingQty as number) > 0 ? (asset.remainingQty as number) : 999;
                                  onUpdateCartQty?.(
                                    asset.category,
                                    asset.rowIndex,
                                    Math.min(max, cartItem.reqQty + 1)
                                  );
                                }}
                                disabled={typeof asset.remainingQty === 'number' && cartItem.reqQty >= (asset.remainingQty as number)}
                                className="w-5 h-5 flex items-center justify-center rounded hover:bg-black/15 active:bg-black/25 transition disabled:opacity-30 disabled:cursor-not-allowed text-white"
                                title="Increase quantity"
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ) : isPending && onOpenManageRequest ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenManageRequest(asset.reqBy);
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border transition ${
                                activeRequesterKey &&
                                normalizeReqByKey(asset.reqBy) === activeRequesterKey
                                  ? 'text-[#037EF3] border-[#037EF3]/40 bg-[#EBF5FF]/60 hover:bg-[#037EF3] hover:text-white'
                                  : 'text-amber-700 border-amber-200 bg-amber-50 hover:bg-amber-100'
                              }`}
                            >
                              <Pencil className="w-2.5 h-2.5" />
                              <span>Edit</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddToCart?.(asset);
                              }}
                              disabled={isOut || isPending || (typeof asset.remainingQty === 'number' && (asset.remainingQty as number) <= 0)}
                              className={`px-3 py-1 text-[11px] font-bold rounded-lg transition ${
                                isOut || isPending || (typeof asset.remainingQty === 'number' && (asset.remainingQty as number) <= 0)
                                  ? 'text-slate-300 bg-slate-100 cursor-not-allowed'
                                  : 'text-[#037ef3] border border-[#037ef3]/30 hover:bg-[#037ef3]/10 active:scale-95'
                              }`}
                            >
                              {isOut ? 'Unavailable' : isPending ? 'Requested' : '+ Add'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-[11px] text-slate-400">
          <span>
            <span className="font-semibold text-slate-700">{filteredAssets.length}</span> /{' '}
            <span className="font-semibold text-slate-700">{assets.length}</span> assets
          </span>
        </div>
      </div>

      {/* Asset Detail Modal */}
      <AssetDetailModal
        asset={activeDetailAsset}
        isOpen={!!activeDetailAsset}
        onClose={() => setDetailAsset(null)}
        isAdmin={isAdmin}
        onEditClick={onEditClick}
        onDeleteClick={onDeleteClick}
        onStatusToggle={onStatusToggle}
        onAddToCart={onAddToCart}
        onUpdateCartQty={onUpdateCartQty}
        onRemoveCartItem={onRemoveCartItem}
        isInCart={
          activeDetailAsset
            ? !!cartItems.find(
                (c) =>
                  c.asset.category === activeDetailAsset.category &&
                  c.asset.rowIndex === activeDetailAsset.rowIndex
              )
            : false
        }
        cartQty={
          activeDetailAsset
            ? cartItems.find(
                (c) =>
                  c.asset.category === activeDetailAsset.category &&
                  c.asset.rowIndex === activeDetailAsset.rowIndex
              )?.reqQty || 0
            : 0
        }
        onOpenCart={onOpenCart}
        onManagePendingRequest={(reqBy) => onOpenManageRequest?.(reqBy)}
        isTogglingStatus={
          activeDetailAsset
            ? togglingId === `${activeDetailAsset.category}-${activeDetailAsset.rowIndex}`
            : false
        }
        onImageClick={openLightbox}
      />

      {/* Inline Lightbox */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <div
            className="bg-white rounded-xl overflow-hidden shadow-2xl max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-50 flex justify-center max-h-[70vh] overflow-hidden p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxSrc}
                alt="Asset preview"
                referrerPolicy="no-referrer"
                className="max-h-[65vh] object-contain rounded"
              />
            </div>
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200">
              {lightboxViewUrl ? (
                <a
                  href={lightboxViewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#037ef3] font-medium hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open in Drive
                </a>
              ) : <span />}
              <button
                onClick={() => setLightboxSrc(null)}
                className="text-xs font-semibold text-slate-700 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── FLOATING BATCH STATUS ACTION BAR ────────────────── */}
      {isAdmin && selectedKeys.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-xl w-11/12 animate-in fade-in-0 slide-in-from-bottom-4 duration-200">
          <div className="bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl rounded-2xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-[#037ef3] text-white text-xs font-bold flex items-center justify-center shadow-2xs">
                {selectedKeys.size}
              </span>
              <span className="text-xs font-bold text-slate-900">
                {selectedKeys.size} {selectedKeys.size === 1 ? 'item' : 'items'} selected
              </span>
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-[11px] font-semibold text-[#037ef3] hover:underline ml-1"
              >
                {selectedKeys.size === filteredAssets.length ? 'Deselect all' : 'Select all'}
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                disabled={batchLoading}
                onClick={() => handleBatchStatus('IN')}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs active:scale-95 disabled:opacity-50"
              >
                {batchLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>In</span>
              </button>

              <button
                type="button"
                disabled={batchLoading}
                onClick={() => handleBatchStatus('OUT')}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs active:scale-95 disabled:opacity-50"
              >
                {batchLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Out</span>
              </button>

              <button
                type="button"
                disabled={batchLoading}
                onClick={handleBatchDelete}
                className="p-1.5 rounded-lg text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition active:scale-95 disabled:opacity-50"
                title="Delete selected items"
                aria-label="Delete selected items"
              >
                <Trash2 className="w-4 h-4" />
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
    </div>
  );
}

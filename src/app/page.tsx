'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AssetTable from '@/components/AssetTable';
import AssetModal from '@/components/AssetModal';
import DeleteModal from '@/components/DeleteModal';
import RequestCartModal from '@/components/RequestCartModal';
import ManageRequestModal from '@/components/ManageRequestModal';
import { Asset, CartItem, AssetCategory } from '@/types/asset';
import { useRBAC } from '@/hooks/useRBAC';
import { normalizeReqByKey, parseReqBy } from '@/lib/requester-utils';
import { AlertCircle, RefreshCw, CheckCircle2 } from 'lucide-react';

export default function Home() {
  const { user, session, role, isAdmin, logout } = useRBAC();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Create / Edit modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);

  // Delete modal
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [assetToDelete, setAssetToDelete] = useState<Asset | null>(null);

  // Inline status toggle tracking
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Request Basket / Cart state
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Active Pending Request state (remembered in browser + lookup across devices)
  const [activeReqBy, setActiveReqBy] = useState<string>('');
  const [isManageReqOpen, setIsManageReqOpen] = useState(false);

  const showSuccess = useCallback((msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => {
      setSuccessMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  // Load basket from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('lcau_request_cart');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setCartItems(parsed);
      }
      const savedReq = localStorage.getItem('lcau_active_request');
      if (savedReq) setActiveReqBy(savedReq);
    } catch {
      // ignore
    }
  }, []);

  const handleSelectActiveReqBy = useCallback((canonicalReqBy: string) => {
    const clean = parseReqBy(canonicalReqBy).canonical;
    setActiveReqBy(clean);
    try {
      if (clean) localStorage.setItem('lcau_active_request', clean);
      else localStorage.removeItem('lcau_active_request');
    } catch {
      // ignore
    }
  }, []);

  const handleOpenManageRequest = useCallback(
    (reqBy?: string) => {
      if (reqBy && reqBy.trim()) {
        handleSelectActiveReqBy(reqBy);
      }
      setIsManageReqOpen(true);
    },
    [handleSelectActiveReqBy]
  );

  const activeRequesterKey = useMemo(() => normalizeReqByKey(activeReqBy), [activeReqBy]);

  const myPendingCount = useMemo(() => {
    if (!activeRequesterKey) return 0;
    return assets.filter(
      (a) => a.status === 'IN' && normalizeReqByKey(a.reqBy) === activeRequesterKey
    ).length;
  }, [assets, activeRequesterKey]);

  // Save basket to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('lcau_request_cart', JSON.stringify(cartItems));
    } catch {
      // ignore
    }
  }, [cartItems]);

  // Reconcile basket items against live inventory whenever assets update
  useEffect(() => {
    if (assets.length === 0) return;
    setCartItems((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next: CartItem[] = [];

      for (const item of prev) {
        // Match by stable Asset ID + Category first, falling back to rowIndex
        const live =
          (item.asset.id
            ? assets.find(
                (a) => a.category === item.asset.category && a.id === item.asset.id
              )
            : undefined) ||
          assets.find(
            (a) => a.category === item.asset.category && a.rowIndex === item.asset.rowIndex
          );

        if (!live) {
          changed = true;
          continue; // Deleted from sheet
        }

        let clampedQty = item.reqQty;
        if (typeof live.remainingQty === 'number' && live.remainingQty > 0 && clampedQty > live.remainingQty) {
          clampedQty = live.remainingQty;
        }

        if (
          live.rowIndex !== item.asset.rowIndex ||
          live.status !== item.asset.status ||
          live.reqBy !== item.asset.reqBy ||
          live.remainingQty !== item.asset.remainingQty ||
          live.name !== item.asset.name ||
          live.image !== item.asset.image ||
          clampedQty !== item.reqQty
        ) {
          changed = true;
          next.push({ asset: live, reqQty: clampedQty });
        } else {
          next.push(item);
        }
      }

      return changed ? next : prev;
    });
  }, [assets]);

  const handleAddToCart = useCallback((asset: Asset) => {
    setCartItems((prev) => {
      const existing = prev.find(
        (item) => item.asset.category === asset.category && item.asset.rowIndex === asset.rowIndex
      );
      const isNumeric = typeof asset.remainingQty === 'number';
      const maxQty = isNumeric && (asset.remainingQty as number) > 0 ? (asset.remainingQty as number) : 999;

      if (existing) {
        if (existing.reqQty >= maxQty) return prev;
        return prev.map((item) =>
          item.asset.category === asset.category && item.asset.rowIndex === asset.rowIndex
            ? { ...item, reqQty: item.reqQty + 1 }
            : item
        );
      }
      return [...prev, { asset, reqQty: 1 }];
    });
  }, []);

  const handleUpdateCartQty = useCallback((category: string, rowIndex: number, qty: number) => {
    if (qty <= 0) {
      setCartItems((prev) =>
        prev.filter((item) => !(item.asset.category === category && item.asset.rowIndex === rowIndex))
      );
      return;
    }
    setCartItems((prev) =>
      prev.map((item) =>
        item.asset.category === category && item.asset.rowIndex === rowIndex
          ? { ...item, reqQty: qty }
          : item
      )
    );
  }, []);

  const handleRemoveCartItem = useCallback((category: string, rowIndex: number) => {
    setCartItems((prev) =>
      prev.filter((item) => !(item.asset.category === category && item.asset.rowIndex === rowIndex))
    );
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const fetchAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/assets', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load assets');
      setAssets(data.assets || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error fetching inventory');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleBatchSuccess = useCallback(
    (count: number, canonicalReqBy: string) => {
      handleSelectActiveReqBy(canonicalReqBy);
      fetchAssets();
      showSuccess(`Submitted request for ${count} ${count === 1 ? 'item' : 'items'}.`);
    },
    [fetchAssets, showSuccess, handleSelectActiveReqBy]
  );

  useEffect(() => {
    fetchAssets();
  }, [fetchAssets]);

  const handleAddClick = () => {
    setModalMode('create');
    setSelectedAsset(null);
    setIsModalOpen(true);
  };

  const handleEditClick = (asset: Asset) => {
    setModalMode('edit');
    setSelectedAsset(asset);
    setIsModalOpen(true);
  };

  const handleDeleteClick = (asset: Asset) => {
    setAssetToDelete(asset);
    setIsDeleteOpen(true);
  };

  // Inline quick toggle for admins (Handover vs Return)
  const handleStatusToggle = useCallback(
    async (asset: Asset) => {
      if (!isAdmin) {
        setError('Admin authorization required.');
        setTimeout(() => setError(null), 4000);
        return;
      }

      const key = `${asset.category}-${asset.rowIndex}`;
      setTogglingId(key);
      const isOut = asset.status === 'OUT';
      const newStatus: 'IN' | 'OUT' = isOut ? 'IN' : 'OUT';

      const payload = isOut
        ? { status: 'IN' as const, reqBy: '', reqQty: 0, expectedId: asset.id }
        : { status: 'OUT' as const, expectedId: asset.id };

      setAssets((prev) =>
        prev.map((a) =>
          a.category === asset.category && a.rowIndex === asset.rowIndex
            ? {
                ...a,
                status: newStatus,
                ...(isOut
                  ? { reqBy: '', reqQty: 0, remainingQty: a.totalQty }
                  : { remainingQty: 0 }),
              }
            : a
        )
      );

      try {
        const res = await fetch(`/api/assets/${asset.category}/${asset.rowIndex}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 401) await logout();
          if (res.status === 409) await fetchAssets();
          throw new Error(data.error || 'Failed to update status');
        }
        showSuccess(isOut ? `Checked IN: ${asset.name}` : `Marked OUT: ${asset.name}`);
      } catch (err: unknown) {
        setAssets((prev) =>
          prev.map((a) =>
            a.category === asset.category && a.rowIndex === asset.rowIndex
              ? {
                  ...a,
                  status: asset.status,
                  reqBy: asset.reqBy,
                  reqQty: asset.reqQty,
                  remainingQty: asset.remainingQty,
                }
              : a
          )
        );
        setError(err instanceof Error ? err.message : 'Status update failed');
      } finally {
        setTogglingId(null);
      }
    },
    [isAdmin, session, showSuccess, logout, fetchAssets]
  );

  // Batch status update for multiple selected assets
  const handleBatchStatusUpdate = useCallback(
    async (
      items: Array<{ category: AssetCategory; rowIndex: number; assetId?: string }>,
      status: 'IN' | 'OUT'
    ) => {
      if (!isAdmin) {
        setError('Admin authorization required.');
        setTimeout(() => setError(null), 4000);
        return;
      }

      try {
        const res = await fetch('/api/assets/batch-status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ items, status }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 401) await logout();
          if (res.status === 409) await fetchAssets();
          throw new Error(data.error || 'Failed to update items in batch');
        }

        showSuccess(data.message || `Marked ${items.length} items ${status}.`);
        await fetchAssets();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Batch update failed');
        setTimeout(() => setError(null), 4000);
        throw err;
      }
    },
    [isAdmin, session, fetchAssets, showSuccess, logout]
  );

  // Batch delete for multiple selected assets
  const handleBatchDelete = useCallback(
    async (items: Array<{ category: AssetCategory; rowIndex: number; assetId?: string }>) => {
      if (!isAdmin) {
        setError('Admin authorization required.');
        setTimeout(() => setError(null), 4000);
        return;
      }

      try {
        const res = await fetch('/api/assets/batch-delete', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ items }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 401) await logout();
          if (res.status === 409) await fetchAssets();
          throw new Error(data.error || 'Failed to delete items in batch');
        }
        showSuccess(data.message || `Deleted ${items.length} items.`);
        await fetchAssets();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Batch delete failed');
        setTimeout(() => setError(null), 4000);
        throw err;
      }
    },
    [isAdmin, session, fetchAssets, showSuccess, logout]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6F8] relative">
      <Navbar user={user} role={role} onLogout={logout} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Page Header */}
        <div className="border-b border-slate-200 pb-4">
          <h1 className="text-2xl font-extrabold text-[#1E252B] tracking-tight">
            Asset Inventory
          </h1>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              <span className="font-medium">{error}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={fetchAssets}
                className="inline-flex items-center gap-1 font-semibold text-rose-800 hover:underline text-[11px]"
              >
                <RefreshCw className="w-3 h-3" /> Retry
              </button>
              <button
                onClick={() => setError(null)}
                className="text-rose-400 hover:text-rose-600 font-bold text-base leading-none"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Floating Success Toast (No layout shift) */}
        {successMessage && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 max-w-md w-11/12 animate-in fade-in-0 slide-in-from-top-4 duration-200">
            <div className="p-3.5 rounded-xl bg-[#1E252B] text-white shadow-xl border border-slate-800 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#00C16E] shrink-0" />
                <span className="font-medium text-slate-100">{successMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="text-slate-400 hover:text-white font-bold text-base leading-none p-1 shrink-0"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Asset Table / Grid */}
        <AssetTable
          assets={assets}
          loading={loading}
          isAdmin={isAdmin}
          onRefresh={fetchAssets}
          onAddClick={handleAddClick}
          onEditClick={handleEditClick}
          onDeleteClick={handleDeleteClick}
          onStatusToggle={handleStatusToggle}
          onBatchStatusUpdate={handleBatchStatusUpdate}
          onBatchDelete={handleBatchDelete}
          cartItems={cartItems}
          onAddToCart={handleAddToCart}
          onUpdateCartQty={handleUpdateCartQty}
          onRemoveCartItem={handleRemoveCartItem}
          onOpenCart={() => setIsCartOpen(true)}
          activeRequesterKey={!isAdmin ? activeRequesterKey : undefined}
          myPendingCount={!isAdmin ? myPendingCount : 0}
          onOpenManageRequest={!isAdmin ? handleOpenManageRequest : undefined}
          togglingId={togglingId}
        />
      </main>

      <Footer />

      {/* Floating Request Basket Bar */}
      {!user && cartItems.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 z-40 animate-in fade-in-0 slide-in-from-bottom-4 duration-200">
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-3.5 px-4 sm:px-5 py-3 rounded-xl bg-[#1E252B] text-white shadow-xl hover:bg-[#2a333c] active:scale-98 transition border border-slate-700"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#037EF3] flex items-center justify-center font-black text-xs text-white">
                {cartItems.reduce((acc, i) => acc + i.reqQty, 0)}
              </div>
              <div className="text-left">
                <span className="text-xs font-bold block leading-tight">Request Basket</span>
                <span className="text-[10px] text-slate-300 font-medium">
                  {cartItems.length} {cartItems.length === 1 ? 'item' : 'items'}
                </span>
              </div>
            </div>
            <span className="text-xs font-bold text-[#037EF3] flex items-center gap-1 sm:ml-2">
              Review &rarr;
            </span>
          </button>
        </div>
      )}

      {/* Bulk Request Cart Modal */}
      <RequestCartModal
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        onSuccess={handleBatchSuccess}
        onConflictRefresh={fetchAssets}
      />

      {/* Manage Existing Pending Request Modal */}
      <ManageRequestModal
        isOpen={isManageReqOpen}
        onClose={() => setIsManageReqOpen(false)}
        assets={assets}
        activeReqBy={activeReqBy}
        onSelectReqBy={handleSelectActiveReqBy}
        onClearActiveReqBy={() => handleSelectActiveReqBy('')}
        onSuccess={(msg) => {
          fetchAssets();
          showSuccess(msg);
        }}
        onConflictRefresh={fetchAssets}
      />

      {/* Admin CRUD Modals */}
      {user && session && (
        <>
          <AssetModal
            isOpen={isModalOpen}
            mode={modalMode}
            asset={selectedAsset}
            onClose={() => setIsModalOpen(false)}
            onSuccess={() => {
              fetchAssets();
              showSuccess(modalMode === 'create' ? 'Asset added.' : 'Asset updated.');
            }}
            accessToken={session.access_token}
          />
          <DeleteModal
            isOpen={isDeleteOpen}
            asset={assetToDelete}
            onClose={() => setIsDeleteOpen(false)}
            onSuccess={() => {
              fetchAssets();
              showSuccess('Asset deleted.');
            }}
            accessToken={session.access_token}
          />
        </>
      )}
    </div>
  );
}

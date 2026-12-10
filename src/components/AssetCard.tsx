'use client';

import React, { useState } from 'react';
import { Trash2, Plus, Minus, Check, Package, Pencil } from 'lucide-react';
import { Asset } from '@/types/asset';
import { getThumbnailUrl } from '@/lib/image-utils';
import { formatPendingSummary, normalizeReqByKey } from '@/lib/requester-utils';

interface AssetCardProps {
  asset: Asset;
  isAdmin: boolean;
  onEditClick: (asset: Asset) => void;
  onDeleteClick: (asset: Asset) => void;
  onStatusToggle: (asset: Asset) => void;
  onDetailClick: (asset: Asset) => void;
  onAddToCart?: (asset: Asset) => void;
  onUpdateCartQty?: (category: string, rowIndex: number, qty: number) => void;
  onRemoveCartItem?: (category: string, rowIndex: number) => void;
  isInCart?: boolean;
  cartQty?: number;
  onImageClick?: (rawImage: string) => void;
  isTogglingStatus: boolean;
  isSelectMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (asset: Asset) => void;
  activeRequesterKey?: string;
  onManagePendingRequest?: (reqBy: string) => void;
}

export default function AssetCard({
  asset,
  isAdmin,
  onStatusToggle,
  onDetailClick,
  onAddToCart,
  onUpdateCartQty,
  onRemoveCartItem,
  isInCart,
  cartQty = 0,
  isTogglingStatus,
  isSelectMode,
  isSelected,
  onToggleSelect,
  activeRequesterKey,
  onManagePendingRequest,
}: AssetCardProps) {
  const [imageError, setImageError] = useState(false);

  React.useEffect(() => {
    setImageError(false);
  }, [asset.image]);

  const thumbnailUrl = getThumbnailUrl(asset.image, 'lg');
  const isOut = asset.status === 'OUT';
  const isPending = asset.status === 'IN' && !!asset.reqBy?.trim();
  const isMyPending =
    isPending && !!activeRequesterKey && normalizeReqByKey(asset.reqBy) === activeRequesterKey;
  const isNumericRemaining = typeof asset.remainingQty === 'number';
  const hasRemaining = isOut || isPending ? false : isNumericRemaining ? (asset.remainingQty as number) > 0 : true;
  const hasImage = !!thumbnailUrl && !imageError;
  const maxQty = isNumericRemaining && (asset.remainingQty as number) > 0 ? (asset.remainingQty as number) : 999;

  const availabilityText = isOut
    ? asset.reqBy?.trim()
      ? `Out · ${formatPendingSummary(asset.reqBy)}`
      : 'Out'
    : isPending
    ? isMyPending
      ? `Requested: ${asset.reqQty || 1} ${asset.unit || ''}`.trim()
      : formatPendingSummary(asset.reqBy, asset.reqQty)
    : isNumericRemaining
    ? `${asset.remainingQty} ${asset.unit || 'left'}`
    : `${asset.totalQty} ${asset.unit || ''}`.trim();

  return (
    <div
      onClick={() => {
        if (isSelectMode && onToggleSelect) {
          onToggleSelect(asset);
        } else {
          onDetailClick(asset);
        }
      }}
      className={`group bg-white rounded-xl overflow-hidden border transition-all duration-150 cursor-pointer select-none flex flex-col ${
        isSelected
          ? 'ring-2 ring-[#037EF3] border-[#037EF3]'
          : 'border-slate-200 hover:border-[#037EF3]/50 hover:shadow-md'
      }`}
    >
      {/* Unobstructed Top Image Frame */}
      <div className="relative aspect-4/3 w-full bg-slate-100 overflow-hidden border-b border-slate-100">
        {hasImage ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            key={thumbnailUrl || 'image'}
            src={thumbnailUrl}
            alt={asset.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            onError={() => setImageError(true)}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-slate-50 text-slate-300">
            <Package className="w-8 h-8" />
          </div>
        )}

        {/* Top-left Select Checkbox */}
        {isAdmin && isSelectMode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect?.(asset);
            }}
            className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md flex items-center justify-center transition shadow-xs ${
              isSelected
                ? 'bg-[#037EF3] text-white border border-[#037EF3]'
                : 'bg-white/95 text-transparent border border-slate-300 hover:border-[#037EF3]'
            }`}
            aria-label={isSelected ? 'Deselect asset' : 'Select asset'}
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          </button>
        )}

        {/* Top-right Status Badge (Admins always; Requesters only if unavailable) */}
        {(isAdmin || isOut || isPending) && (
          <span
            className={`absolute top-2.5 right-2.5 text-[10px] font-bold px-2 py-0.5 rounded shadow-xs text-white pointer-events-none ${
              isOut
                ? 'bg-[#F85A40]'
                : isMyPending && !isAdmin
                ? 'bg-[#037EF3]'
                : isPending
                ? 'bg-amber-500'
                : 'bg-[#00C16E]'
            }`}
          >
            {isOut ? 'OUT' : isMyPending && !isAdmin ? 'YOURS' : isPending ? 'PENDING' : 'IN'}
          </span>
        )}
      </div>

      {/* Clean White Card Body */}
      <div className="p-3 sm:p-3.5 flex-1 flex flex-col justify-between gap-2.5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
            {asset.category} {asset.id ? `· ${asset.id}` : ''}
          </p>
          <h3
            className="text-xs sm:text-sm font-bold text-[#1E252B] line-clamp-2 leading-snug mt-0.5"
            title={asset.name}
          >
            {asset.name}
          </h3>
        </div>

        {/* Bottom Row: Availability + Action */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <span
            title={isPending || isOut ? asset.reqBy || availabilityText : availabilityText}
            className={`text-xs font-bold truncate ${
              isOut
                ? 'text-slate-400'
                : isMyPending && !isAdmin
                ? 'text-[#037EF3]'
                : isPending
                ? 'text-amber-600'
                : 'text-[#037EF3]'
            }`}
          >
            {availabilityText}
          </span>

          {isAdmin ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStatusToggle(asset);
              }}
              disabled={isTogglingStatus}
              className={`h-7 px-2.5 rounded-lg flex items-center justify-center font-bold text-[11px] shrink-0 transition disabled:opacity-50 ${
                isOut
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-600 hover:text-white'
                  : isPending
                  ? 'bg-[#037EF3] text-white hover:bg-[#0266C5]'
                  : 'bg-slate-100 text-[#52565E] hover:bg-slate-200'
              }`}
            >
              {isTogglingStatus ? (
                <span className="w-2.5 h-2.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : isOut ? (
                'Check In'
              ) : isPending ? (
                'Hand Over'
              ) : (
                'Out'
              )}
            </button>
          ) : isInCart ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 h-7 flex items-center bg-[#037EF3] text-white rounded-lg p-0.5"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (cartQty <= 1) {
                    onRemoveCartItem?.(asset.category, asset.rowIndex);
                  } else {
                    onUpdateCartQty?.(asset.category, asset.rowIndex, cartQty - 1);
                  }
                }}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-black/15 transition text-white"
                aria-label="Decrease quantity"
              >
                {cartQty <= 1 ? (
                  <Trash2 className="w-3 h-3" />
                ) : (
                  <Minus className="w-3 h-3" />
                )}
              </button>

              <span className="min-w-[18px] px-1 text-center text-xs font-black select-none leading-none">
                {cartQty}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateCartQty?.(
                    asset.category,
                    asset.rowIndex,
                    Math.min(maxQty, cartQty + 1)
                  );
                }}
                disabled={isNumericRemaining && cartQty >= (asset.remainingQty as number)}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-black/15 transition disabled:opacity-35 disabled:cursor-not-allowed text-white"
                aria-label="Increase quantity"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          ) : isMyPending && onManagePendingRequest ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onManagePendingRequest(asset.reqBy);
              }}
              className="shrink-0 h-7 px-2.5 rounded-lg flex items-center gap-1 text-xs font-bold border border-[#037EF3]/40 text-[#037EF3] hover:bg-[#037EF3] hover:text-white active:scale-95 transition"
              aria-label="Edit your pending request"
            >
              <Pencil className="w-3 h-3" />
              <span>Edit</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddToCart?.(asset);
              }}
              disabled={isOut || isPending || !hasRemaining}
              className={`shrink-0 h-7 px-2.5 rounded-lg flex items-center gap-1 text-xs font-bold transition ${
                isOut || isPending || !hasRemaining
                  ? 'bg-slate-100 text-slate-300 cursor-not-allowed'
                  : 'border border-[#037EF3]/40 text-[#037EF3] hover:bg-[#037EF3] hover:text-white active:scale-95'
              }`}
              aria-label="Add to basket"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

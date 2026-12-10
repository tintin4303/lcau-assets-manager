'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error('Application error:', error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F6F8] px-4">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 shadow-xs text-center space-y-5">
        <div className="w-11 h-11 rounded-lg bg-[#F85A40]/10 text-[#F85A40] flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-black text-[#1E252B] tracking-tight">
            Something went wrong
          </h1>
          <p className="text-xs text-[#52565E]">
            Unable to load this view right now. Please try again.
          </p>
          {error.digest && (
            <p className="text-[11px] font-mono text-slate-400">
              Ref: {error.digest}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => retry()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#037EF3] hover:bg-[#0264C2] text-white text-xs font-bold transition shadow-2xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>

          <Link
            href="/"
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[#1E252B] text-xs font-bold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Assets</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

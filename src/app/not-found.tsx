import Link from 'next/link';
import { FileQuestion, ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F6F8] px-4">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 shadow-xs text-center space-y-5">
        <div className="w-11 h-11 rounded-lg bg-[#EBF5FF] text-[#037EF3] flex items-center justify-center mx-auto">
          <FileQuestion className="w-5 h-5" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#037EF3]">
            Error 404
          </p>
          <h1 className="text-xl font-black text-[#1E252B] tracking-tight">
            Page not found
          </h1>
          <p className="text-xs text-[#52565E]">
            This page does not exist or has been moved.
          </p>
        </div>

        <div className="pt-1">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-lg bg-[#037EF3] hover:bg-[#0264C2] text-white text-xs font-bold transition shadow-2xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Assets</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

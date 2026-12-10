import React from 'react';

export default function Footer() {
  return (
    <footer className="bg-white border-t border-slate-200 mt-auto py-4">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-2">
        <span className="font-semibold text-slate-700">
          AIESEC LCAU <span className="text-[#037ef3]">26.27</span>
        </span>
        <span className="text-slate-400">Finance &amp; Legality</span>
      </div>
    </footer>
  );
}

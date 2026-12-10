'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Package, Menu, X, LogOut, LogIn } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { UserRole } from '@/types/rbac';

interface NavbarProps {
  user: User | null;
  role?: UserRole;
  onLogout: () => Promise<void>;
}

interface NavLinkItem {
  href: string;
  label: string;
}

export default function Navbar({ user, role = 'requester', onLogout }: NavbarProps) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const isLCVP = role === 'lcvp';
  const isHolder = role === 'holder';
  const isAuthenticated = !!user;

  const navLinks: NavLinkItem[] = [{ href: '/', label: 'Assets' }];
  if (isHolder || isLCVP) {
    navLinks.push({ href: '/requests', label: 'Requests' });
    navLinks.push({ href: '/events', label: 'Events' });
  }
  if (isLCVP) {
    navLinks.push({ href: '/lcvp/accounts', label: 'Team' });
  }

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          {/* Left: Brand + Desktop Inline Nav */}
          <div className="flex items-center gap-8 h-full">
            <Link href="/" className="flex items-center gap-2.5 group shrink-0">
              <div className="w-8 h-8 rounded-lg bg-[#037EF3] flex items-center justify-center text-white group-hover:bg-[#0266C5] transition">
                <Package className="w-4 h-4" />
              </div>
              <div className="leading-none">
                <span className="font-black tracking-tight text-base text-[#037EF3]">
                  AIESEC
                </span>
                <span className="font-bold text-base text-[#1E252B] ml-1">
                  LCAU
                </span>
              </div>
            </Link>

            {/* Desktop Navigation (aiesec.org inline bar with bottom active indicator) */}
            <nav aria-label="Primary" className="hidden md:flex items-center gap-1 h-full">
              {navLinks.map((item) => {
                const isActive =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative h-full inline-flex items-center px-3 text-[13px] font-bold transition whitespace-nowrap ${
                      isActive
                        ? 'text-[#037EF3]'
                        : 'text-[#52565E] hover:text-[#1E252B]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-2 right-2 h-[3px] bg-[#037EF3]"
                      />
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Desktop Auth + Mobile Menu Toggle */}
          <div className="flex items-center gap-2">
            <div className="hidden md:flex items-center gap-3">
              {isAuthenticated && user ? (
                <>
                  <div className="text-right leading-tight">
                    <p className="text-xs font-bold text-[#1E252B] max-w-[180px] truncate">
                      {user.email}
                    </p>
                    <p className="text-[11px] font-bold text-[#037EF3]">
                      {isLCVP ? 'LCVP' : isHolder ? 'Asset Holder' : 'Member'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-[#52565E] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#037EF3] text-[#037EF3] hover:bg-[#037EF3] hover:text-white text-xs font-bold transition"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </Link>
              )}
            </div>

            {/* Mobile Nav Menu */}
            <div className="relative md:hidden" ref={menuRef}>
              <button
                type="button"
                onClick={() => setIsOpen((v) => !v)}
                className="p-2 rounded-lg text-[#1E252B] hover:bg-slate-100 border border-slate-200 transition flex items-center gap-1.5"
                aria-label="Toggle navigation menu"
                aria-expanded={isOpen}
                aria-controls="mobile-nav-menu"
              >
                {isOpen ? (
                  <X className="w-4 h-4" />
                ) : (
                  <Menu className="w-4 h-4" />
                )}
              </button>

              {isOpen && (
                <nav
                  id="mobile-nav-menu"
                  aria-label="Mobile"
                  className="absolute right-0 top-full mt-2 w-56 bg-white rounded-xl border border-slate-200 shadow-xl p-1.5 z-50"
                >
                  {user && (
                    <div className="px-3 py-2 border-b border-slate-100 mb-1">
                      <p className="text-xs font-bold text-[#1E252B] truncate">
                        {user.email}
                      </p>
                      <p className="text-[11px] text-[#037EF3] font-bold mt-0.5">
                        {isLCVP ? 'LCVP' : isHolder ? 'Asset Holder' : 'Member'}
                      </p>
                    </div>
                  )}

                  <div className="space-y-0.5 text-xs font-bold">
                    {navLinks.map((item) => {
                      const isActive =
                        item.href === '/'
                          ? pathname === '/'
                          : pathname.startsWith(item.href);

                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => setIsOpen(false)}
                          className={`block px-3 py-2 rounded-lg border-l-2 transition ${
                            isActive
                              ? 'border-[#037EF3] bg-[#EBF5FF] text-[#037EF3]'
                              : 'border-transparent text-[#52565E] hover:bg-slate-100 hover:text-[#1E252B]'
                          }`}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>

                  <div className="pt-1 mt-1 border-t border-slate-100">
                    {isAuthenticated ? (
                      <button
                        type="button"
                        onClick={async () => {
                          setIsOpen(false);
                          await onLogout();
                        }}
                        className="w-full text-left px-3 py-2 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-bold transition"
                      >
                        Sign Out
                      </button>
                    ) : (
                      <Link
                        href="/login"
                        onClick={() => setIsOpen(false)}
                        className="block px-3 py-2 rounded-lg text-[#037EF3] hover:bg-[#EBF5FF] text-xs font-bold transition"
                      >
                        Sign In
                      </Link>
                    )}
                  </div>
                </nav>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

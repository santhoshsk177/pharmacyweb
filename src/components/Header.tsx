import { ShoppingBag, User } from 'lucide-react';
import type { UserProfile } from '../types';

export type AppView = 'storefront' | 'dashboard' | 'admin';

interface HeaderProps {
  view: AppView;
  user: UserProfile | null;
  cartCount: number;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenCart: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function Header({
  view,
  user,
  cartCount,
  onNavigate,
  onOpenCart,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  const isStaff = user?.role === 'admin' || user?.role === 'pharmacist';

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('storefront')}
          className="text-lg font-bold tracking-tight text-[#0B5FA5] whitespace-nowrap shrink-0 cursor-pointer"
        >
          SmartCare Pharmacy
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#526071]">
          <button
            type="button"
            onClick={() => onNavigate('storefront', 'catalogue')}
            className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Medicines
          </button>
          <button
            type="button"
            onClick={() => onNavigate('storefront', 'categories')}
            className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Categories
          </button>
          <button
            type="button"
            onClick={() => onNavigate('storefront', 'offers')}
            className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Offers
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              view === 'dashboard' ? 'text-[#0B5FA5]' : ''
            }`}
          >
            Account
          </button>
          {isStaff && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className={`hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'admin' ? 'text-[#0B5FA5]' : ''
              }`}
            >
              Admin
            </button>
          )}
        </nav>

        {/* Zone 3: Primary actions */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            aria-label="Open shopping cart"
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          >
            <ShoppingBag className="w-4 h-4 text-[#0B5FA5]" />
            <span>Cart ({cartCount})</span>
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => (view === 'dashboard' ? onSignOut() : onNavigate('dashboard'))}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0B5FA5] hover:bg-[#084980] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <User className="w-3.5 h-3.5" />
              <span>{view === 'dashboard' ? 'Sign Out' : user.fullName.split(' ')[0]}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0B5FA5] hover:bg-[#084980] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

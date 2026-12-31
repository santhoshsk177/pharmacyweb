import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FileText,
  Heart,
  MessageSquare,
  Search,
  ShoppingBag,
  Star,
} from 'lucide-react';
import type {
  Address,
  CartItem,
  Category,
  Coupon,
  Medicine,
  OdaMessage,
  Prescription,
  Order,
  Review,
  UserProfile,
} from './types';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';
import { Header, type AppView } from './components/Header';
import { MedicineImage } from './components/MedicineImage';
import { CartDrawer } from './components/CartDrawer';
import { MedicineDetailModal } from './components/MedicineDetailModal';
import { OdaChatbot } from './components/OdaChatbot';
import { CustomerDashboard } from './components/CustomerDashboard';
import { AdminDashboard } from './components/AdminDashboard';

const HERO_IMAGE = '/src/assets/images/hero_pharmacy_banner_1798710976907.jpg';

function createSessionKey(): string {
  return `oda_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function App() {
  const [view, setView] = useState<AppView>('storefront');
  const [dashboardTab, setDashboardTab] = useState<'orders' | 'prescriptions' | 'profile'>('orders');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Public catalog data
  const [categories, setCategories] = useState<Category[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeCategory, setActiveCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc' | 'discount'>('featured');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [rxFilter, setRxFilter] = useState<'all' | 'otc' | 'rx'>('all');

  // Authenticated state
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [wishlist, setWishlist] = useState<Medicine[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);

  // Overlays
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedMedicineId, setSelectedMedicineId] = useState<number | null>(null);
  const [odaOpen, setOdaOpen] = useState(false);
  const [odaLanguage, setOdaLanguage] = useState<'en' | 'ta'>('en');
  const [odaSessionKey, setOdaSessionKey] = useState(createSessionKey);
  const [externalOdaMessages, setExternalOdaMessages] = useState<OdaMessage[] | null>(null);

  // Toast notifications
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const [catRes, medRes, cpnRes, revRes] = await Promise.all([
        fetch('/api/categories'),
        fetch('/api/medicines'),
        fetch('/api/coupons'),
        fetch('/api/reviews'),
      ]);
      const [catData, medData, cpnData, revData] = await Promise.all([
        catRes.json(),
        medRes.json(),
        cpnRes.json(),
        revRes.json(),
      ]);
      setCategories(Array.isArray(catData.categories) ? catData.categories : []);
      setMedicines(Array.isArray(medData.medicines) ? medData.medicines : []);
      setCoupons(Array.isArray(cpnData.coupons) ? cpnData.coupons : []);
      setReviews(Array.isArray(revData.reviews) ? revData.reviews : []);
    } catch {
      showToast('Could not load pharmacy catalogue.', 'error');
    } finally {
      setLoadingCatalog(false);
    }
  }, [showToast]);

  const loadUserData = useCallback(async () => {
    try {
      const [meRes, cartRes, wishRes, addrRes, rxRes, ordRes] = await Promise.all([
        authFetch('/api/auth/me'),
        authFetch('/api/cart'),
        authFetch('/api/wishlist'),
        authFetch('/api/addresses'),
        authFetch('/api/prescriptions'),
        authFetch('/api/orders'),
      ]);
      if (meRes.ok) {
        const me = await meRes.json();
        setUser(me.user);
        setOdaLanguage(me.user?.preferredLanguage === 'ta' ? 'ta' : 'en');
      }
      if (cartRes.ok) setCartItems((await cartRes.json()).items ?? []);
      if (wishRes.ok) setWishlist((await wishRes.json()).items ?? []);
      if (addrRes.ok) setAddresses((await addrRes.json()).addresses ?? []);
      if (rxRes.ok) setPrescriptions((await rxRes.json()).prescriptions ?? []);
      if (ordRes.ok) setOrders((await ordRes.json()).orders ?? []);
    } catch {
      // Silently handle unauthenticated state
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        await loadUserData();
      } else {
        setUser(null);
        setCartItems([]);
        setWishlist([]);
        setAddresses([]);
        setPrescriptions([]);
        setOrders([]);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [loadUserData]);

  async function handleSignIn() {
    try {
      await signInWithGoogle();
      showToast('Signed in to SmartCare Pharmacy.');
    } catch {
      showToast('Sign-in was cancelled or blocked.', 'error');
    }
  }

  async function handleSignOut() {
    await logOut();
    setView('storefront');
    showToast('Signed out.');
  }

  function handleNavigate(nextView: AppView, sectionId?: string) {
    if (nextView === 'dashboard' && !user) {
      handleSignIn();
      return;
    }
    if (nextView === 'admin' && (!user || (user.role !== 'admin' && user.role !== 'pharmacist'))) {
      showToast('Admin or pharmacist account required.', 'error');
      return;
    }
    setView(nextView);
    if (sectionId) {
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function handleAddToCart(medicineId: number) {
    if (!user) {
      handleSignIn();
      return;
    }
    try {
      const res = await authFetch('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ medicineId, quantity: 1 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not add item.');
      setCartItems(data.items ?? []);
      showToast('Added to cart.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add item.', 'error');
    }
  }

  async function handleUpdateCartQty(medicineId: number, quantity: number) {
    try {
      const res = await authFetch(`/api/cart/${medicineId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not update quantity.');
      setCartItems(data.items ?? []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  }

  async function handleRemoveCartItem(medicineId: number) {
    try {
      const res = await authFetch(`/api/cart/${medicineId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not remove item.');
      setCartItems(data.items ?? []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Remove failed.', 'error');
    }
  }

  async function handleToggleWishlist(medicineId: number) {
    if (!user) {
      handleSignIn();
      return;
    }
    try {
      const res = await authFetch('/api/wishlist/toggle', {
        method: 'POST',
        body: JSON.stringify({ medicineId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not update wishlist.');
      const wishRes = await authFetch('/api/wishlist');
      if (wishRes.ok) setWishlist((await wishRes.json()).items ?? []);
      showToast(data.saved ? 'Saved to wishlist.' : 'Removed from wishlist.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  }

  const wishlistIds = useMemo(() => new Set(wishlist.map((w) => w.id)), [wishlist]);

  const filteredMedicines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return medicines
      .filter((m) => {
        if (activeCategory !== 'all') {
          const catObj = categories.find((c) => c.slug === activeCategory);
          if (catObj && m.categoryId !== catObj.id) return false;
        }
        if (inStockOnly && m.stockQuantity === 0) return false;
        if (rxFilter === 'otc' && m.prescriptionRequired) return false;
        if (rxFilter === 'rx' && !m.prescriptionRequired) return false;
        if (q) {
          return (
            m.name.toLowerCase().includes(q) ||
            m.brandName.toLowerCase().includes(q) ||
            m.genericName.toLowerCase().includes(q) ||
            m.categoryName.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') return a.finalPriceInr - b.finalPriceInr;
        if (sortBy === 'price_desc') return b.finalPriceInr - a.finalPriceInr;
        if (sortBy === 'discount') return b.discountPercent - a.discountPercent;
        return Number(b.isFeatured) - Number(a.isFeatured);
      });
  }, [medicines, categories, activeCategory, inStockOnly, rxFilter, searchQuery, sortBy]);

  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return medicines
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.brandName.toLowerCase().includes(q) ||
          m.genericName.toLowerCase().includes(q),
      )
      .slice(0, 5);
  }, [medicines, searchQuery]);

  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7FA] text-[#0F172A]">
      <Header
        view={view}
        user={user}
        cartCount={cartCount}
        onNavigate={handleNavigate}
        onOpenCart={() => setCartOpen(true)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      <main className="flex-1">
        {view === 'admin' && user ? (
          <AdminDashboard
            categories={categories}
            onCatalogChanged={loadCatalog}
            onToast={showToast}
          />
        ) : view === 'dashboard' && user ? (
          <CustomerDashboard
            user={user}
            initialTab={dashboardTab}
            orders={orders}
            prescriptions={prescriptions}
            addresses={addresses}
            wishlist={wishlist}
            onRefresh={loadUserData}
            onProfileUpdated={(updated) => {
              setUser(updated);
              setOdaLanguage(updated.preferredLanguage);
            }}
            onAddToCart={handleAddToCart}
            onToggleWishlist={handleToggleWishlist}
            onResumeOdaChat={(sessionKey, msgs) => {
              setOdaSessionKey(sessionKey);
              setExternalOdaMessages(msgs);
              setOdaOpen(true);
            }}
            onToast={showToast}
          />
        ) : (
          <>
            {/* HERO SECTION */}
            <section className="bg-white border-b border-slate-200/70">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                    <div className="space-y-3">
                      <p className="text-xs font-medium text-[#1E8E68]">
                        Your Health, Our Priority · Licensed Pharmacy &amp; ODA Assistant
                      </p>
                      <h1
                        className="text-3xl sm:text-5xl font-bold text-[#0F172A] leading-[1.1] tracking-tight"
                        style={{ textWrap: 'balance' }}
                      >
                        Trusted medicines, verified prescriptions, calm guidance.
                      </h1>
                      <p className="text-base text-[#526071] max-w-xl leading-relaxed">
                        Browse authentic over-the-counter and prescription medicines, upload your prescription for pharmacist review, or chat with ODA in English or Tamil for live stock and pricing.
                      </p>
                    </div>

                    {/* Search bar with autocomplete */}
                    <div className="relative max-w-xl">
                      <div className="flex items-center bg-[#F5F7FA] border border-slate-200 rounded-xl px-4 py-3 focus-within:ring-2 focus-within:ring-[#0B5FA5]/25 focus-within:border-[#0B5FA5] focus-within:bg-white transition-colors">
                        <Search className="w-4 h-4 text-[#526071] mr-3 shrink-0" />
                        <input
                          type="text"
                          value={searchQuery}
                          onFocus={() => setShowSuggestions(true)}
                          onBlur={() => window.setTimeout(() => setShowSuggestions(false), 180)}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search by medicine name, brand, or generic..."
                          className="w-full bg-transparent text-sm text-[#0F172A] focus:outline-none"
                        />
                      </div>
                      {showSuggestions && searchSuggestions.length > 0 && (
                        <div className="absolute left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-20">
                          {searchSuggestions.map((med) => (
                            <button
                              key={med.id}
                              type="button"
                              onClick={() => {
                                setSelectedMedicineId(med.id);
                                setShowSuggestions(false);
                              }}
                              className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[#F5F7FA] cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#0F172A] truncate">{med.name}</p>
                                <p className="text-xs text-[#526071] truncate">{med.genericName}</p>
                              </div>
                              <span className="text-xs font-semibold text-[#0B5FA5] tabular-nums ml-3 shrink-0">
                                ₹{med.finalPriceInr.toFixed(2)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Primary action + quiet secondary */}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          document.getElementById('catalogue')?.scrollIntoView({ behavior: 'smooth' })
                        }
                        className="px-6 py-3 bg-[#0B5FA5] hover:bg-[#084980] text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Browse Medicines
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!user) {
                            handleSignIn();
                          } else {
                            setDashboardTab('prescriptions');
                            setView('dashboard');
                          }
                        }}
                        className="inline-flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 hover:border-slate-300 text-[#0F172A] text-sm font-medium rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-4 h-4 text-[#0B5FA5]" />
                        Upload Prescription
                      </button>
                      <button
                        type="button"
                        onClick={() => setOdaOpen(true)}
                        className="inline-flex items-center gap-2 px-4 py-3 text-[#0B5FA5] hover:underline text-sm font-medium cursor-pointer whitespace-nowrap"
                      >
                        <MessageSquare className="w-4 h-4" />
                        Ask ODA (EN / தமிழ்)
                      </button>
                    </div>
                  </div>

                  {/* Hero photography */}
                  <div className="lg:col-span-6">
                    <div className="rounded-2xl overflow-hidden bg-[#EEF3F8] aspect-[16/10] lg:aspect-auto lg:h-full min-h-[280px]">
                      <MedicineImage
                        src={HERO_IMAGE}
                        alt="SmartCare Pharmacy clean clinical counter"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* CATEGORIES */}
            <section id="categories" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-8">
              <div className="flex items-end justify-between mb-6">
                <div>
                  <h2 className="text-2xl font-semibold text-[#0F172A]">Popular Categories</h2>
                  <p className="text-sm text-[#526071] mt-1">Select a department to filter the catalogue.</p>
                </div>
                {activeCategory !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setActiveCategory('all')}
                    className="text-xs font-medium text-[#0B5FA5] hover:underline cursor-pointer"
                  >
                    Show all
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {categories.map((cat) => {
                  const selected = activeCategory === cat.slug;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setActiveCategory(selected ? 'all' : cat.slug);
                        document.getElementById('catalogue')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`group text-left bg-white rounded-xl overflow-hidden border transition-all cursor-pointer ${
                        selected ? 'border-[#0B5FA5] ring-2 ring-[#0B5FA5]/20' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="aspect-[4/3] bg-[#F5F7FA] overflow-hidden">
                        <MedicineImage
                          src={cat.imageUrl}
                          alt={cat.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="p-3">
                        <p className="text-xs font-semibold text-[#0F172A] truncate">{cat.name}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* MEDICINE CATALOGUE */}
            <section id="catalogue" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-2xl font-semibold text-[#0F172A]">Verified Medicine Catalogue</h2>
                  <p className="text-sm text-[#526071] mt-1 tabular-nums">
                    Showing {filteredMedicines.length} of {medicines.length} sample pharmacy items
                  </p>
                </div>

                {/* Filter & sort bar */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center p-1 bg-slate-200/70 rounded-lg">
                    {[
                      { id: 'all' as const, label: 'All' },
                      { id: 'otc' as const, label: 'OTC' },
                      { id: 'rx' as const, label: 'Rx Only' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRxFilter(opt.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                          rxFilter === opt.id
                            ? 'bg-white text-[#0F172A] shadow-sm'
                            : 'text-[#526071] hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-[#526071] px-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inStockOnly}
                      onChange={(e) => setInStockOnly(e.target.checked)}
                    />
                    In stock
                  </label>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-[#0F172A]"
                  >
                    <option value="featured">Featured</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="discount">Highest Discount</option>
                  </select>
                </div>
              </div>

              {loadingCatalog ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="bg-white rounded-2xl border border-slate-200 h-80 animate-pulse" />
                  ))}
                </div>
              ) : filteredMedicines.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
                  <p className="text-base font-semibold text-[#0F172A]">No matching medicines</p>
                  <p className="text-sm text-[#526071]">Try clearing your filters or ask ODA for help.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setActiveCategory('all');
                      setRxFilter('all');
                      setInStockOnly(false);
                    }}
                    className="px-4 py-2 text-xs font-medium bg-[#EAF3FA] text-[#0B5FA5] rounded-lg cursor-pointer"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {filteredMedicines.map((med) => {
                    const wishlisted = wishlistIds.has(med.id);
                    return (
                      <article
                        key={med.id}
                        className="group bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedMedicineId(med.id)}
                          className="aspect-[4/3] bg-[#F5F7FA] overflow-hidden cursor-pointer block w-full"
                        >
                          <MedicineImage
                            src={med.imageUrl}
                            alt={med.name}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        </button>
                        <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                          <div>
                            <p className="text-[11px] text-[#526071] truncate">
                              {med.categoryName} · {med.prescriptionRequired ? 'Rx required' : 'OTC'}
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedMedicineId(med.id)}
                              className="text-left text-sm font-semibold text-[#0F172A] hover:text-[#0B5FA5] mt-1 leading-snug line-clamp-2 cursor-pointer"
                            >
                              {med.name}
                            </button>
                            <p className="text-xs text-[#526071] mt-1 truncate">{med.genericName}</p>
                          </div>

                          <div className="space-y-3">
                            <div className="flex items-baseline justify-between tabular-nums">
                              <div className="flex items-baseline gap-2">
                                <span className="text-base font-semibold text-[#0F172A]">
                                  ₹{med.finalPriceInr.toFixed(2)}
                                </span>
                                {med.discountPercent > 0 && (
                                  <span className="text-xs text-[#526071] line-through">
                                    ₹{med.priceInr.toFixed(2)}
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-[#1E8E68]">
                                {med.stockQuantity > 0 ? 'In stock' : 'Sold out'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={med.stockQuantity === 0}
                                onClick={() => handleAddToCart(med.id)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-[#0B5FA5] hover:bg-[#084980] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-40 transition-colors"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                Add to Cart
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleWishlist(med.id)}
                                aria-label="Save to wishlist"
                                className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
                                  wishlisted
                                    ? 'border-red-200 bg-red-50 text-red-600'
                                    : 'border-slate-200 text-[#526071] hover:border-slate-300'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* SPECIAL OFFERS & REVIEWS */}
            <section id="offers" className="bg-white border-y border-slate-200/70 py-14 mt-8">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
                <div>
                  <h2 className="text-2xl font-semibold text-[#0F172A]">Active Pharmacy Offers</h2>
                  <p className="text-sm text-[#526071] mt-1">Apply any code during cart checkout for instant savings.</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-6">
                    {coupons.map((cpn) => (
                      <div key={cpn.id} className="bg-[#F5F7FA] rounded-2xl p-5 flex flex-col justify-between gap-3">
                        <div>
                          <p className="text-sm font-mono font-semibold text-[#0B5FA5]">{cpn.code}</p>
                          <p className="text-sm text-[#0F172A] mt-1.5 leading-relaxed">{cpn.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(cpn.code);
                            showToast(`Copied coupon code ${cpn.code}`);
                          }}
                          className="text-xs font-medium text-[#0B5FA5] hover:underline w-fit cursor-pointer"
                        >
                          Copy code
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-100">
                  <h2 className="text-2xl font-semibold text-[#0F172A]">Customer Reviews</h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
                    {reviews.map((rev) => (
                      <div key={rev.id} className="border border-slate-200 rounded-2xl p-5 space-y-3">
                        <div className="flex items-center justify-between text-xs text-[#526071]">
                          <span className="font-semibold text-[#0F172A]">
                            {rev.reviewerName} · {rev.reviewerCity}
                          </span>
                          <span className="inline-flex items-center gap-1 text-amber-600 tabular-nums">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            {rev.rating}.0
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-[#0F172A]">{rev.title}</p>
                        <p className="text-sm text-[#526071] leading-relaxed">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 md:grid-cols-3 gap-8 text-sm text-[#526071]">
          <div className="space-y-2">
            <p className="text-base font-bold text-[#0B5FA5]">SmartCare Pharmacy</p>
            <p className="leading-relaxed">
              Your Health, Our Priority. Sample development catalogue clearly separated from licensed production pharmacy stock.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#0F172A]">Customer Care</p>
            <p>Anna Salai, Chennai, Tamil Nadu</p>
            <p>Support: care@smartcarepharmacy.example</p>
            <p>Medical emergency: Call 108 / 112</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#0F172A]">Safety &amp; Compliance</p>
            <p>Rx medicines require pharmacist verification</p>
            <p>ODA provides general information only</p>
            <p>Payments run in Razorpay Test Mode</p>
          </div>
        </div>
        <div className="border-t border-slate-100 py-4 text-center text-xs text-[#526071]">
          © {new Date().getFullYear()} SmartCare Pharmacy. All rights reserved.
        </div>
      </footer>

      {/* Cart & Checkout Drawer */}
      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        user={user}
        items={cartItems}
        addresses={addresses}
        prescriptions={prescriptions}
        onSignIn={handleSignIn}
        onUpdateQty={handleUpdateCartQty}
        onRemove={handleRemoveCartItem}
        onOpenPrescriptionUpload={() => {
          setCartOpen(false);
          setDashboardTab('prescriptions');
          setView('dashboard');
        }}
        onAddressAdded={(addr) => setAddresses((prev) => [addr, ...prev])}
        onOrderSuccess={(orderNumber, paymentRef) => {
          setCartOpen(false);
          showToast(
            paymentRef
              ? `Order ${orderNumber} confirmed (${paymentRef}).`
              : `Order ${orderNumber} confirmed (Cash on Delivery).`,
          );
          loadUserData();
          loadCatalog();
          setDashboardTab('orders');
          setView('dashboard');
        }}
      />

      {/* Product Detail Modal */}
      <MedicineDetailModal
        medicineId={selectedMedicineId}
        onClose={() => setSelectedMedicineId(null)}
        isWishlisted={selectedMedicineId !== null && wishlistIds.has(selectedMedicineId)}
        onToggleWishlist={handleToggleWishlist}
        onAddToCart={handleAddToCart}
      />

      {/* Floating ODA AI Chatbot */}
      <OdaChatbot
        isOpen={odaOpen}
        onToggle={() => setOdaOpen((v) => !v)}
        user={user}
        language={odaLanguage}
        onLanguageChange={setOdaLanguage}
        onAddToCart={handleAddToCart}
        onOpenMedicine={(id) => {
          setSelectedMedicineId(id);
        }}
        activeSessionKey={odaSessionKey}
        externalMessages={externalOdaMessages}
        onClearExternalMessages={() => setExternalOdaMessages(null)}
      />

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className={`fixed bottom-5 left-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-medium ${
              toast.tone === 'error'
                ? 'bg-red-700 text-white'
                : 'bg-[#0F172A] text-white'
            }`}
          >
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Prevent layout flash before auth resolves only for staff tabs */}
      {!authReady && null}
    </div>
  );
}

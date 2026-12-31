import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Heart, ShieldAlert, ShoppingBag, Star, X } from 'lucide-react';
import type { Medicine, Review } from '../types';
import { MedicineImage } from './MedicineImage';

interface MedicineDetailModalProps {
  medicineId: number | null;
  onClose: () => void;
  isWishlisted: boolean;
  onToggleWishlist: (medicineId: number) => void;
  onAddToCart: (medicineId: number) => void;
}

export function MedicineDetailModal({
  medicineId,
  onClose,
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
}: MedicineDetailModalProps) {
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!medicineId) {
      setMedicine(null);
      return;
    }
    let active = true;
    setLoading(true);
    fetch(`/api/medicines/${medicineId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setMedicine(data.medicine ?? null);
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [medicineId]);

  return (
    <AnimatePresence>
      {medicineId !== null && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-4 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 z-50 sm:w-full sm:max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs text-[#526071]">
                {medicine ? `${medicine.categoryName} · ${medicine.sku}` : 'Product details'}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close product details"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-[#526071] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loading || !medicine ? (
              <div className="p-12 text-center text-sm text-[#526071]">
                {loading ? 'Loading medicine details...' : 'Medicine not found.'}
              </div>
            ) : (
              <div className="overflow-y-auto p-6 sm:p-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#F5F7FA]">
                    <MedicineImage src={medicine.imageUrl} alt={medicine.name} />
                  </div>

                  <div className="space-y-4">
                    <div>
                      <p className="text-xs text-[#526071]">
                        {medicine.brandName} · {medicine.manufacturer}
                      </p>
                      <h2 className="text-2xl font-semibold text-[#0F172A] mt-1 leading-tight">
                        {medicine.name}
                      </h2>
                      <p className="text-sm text-[#526071] mt-1">
                        {medicine.genericName} · {medicine.packSize}
                      </p>
                    </div>

                    <div className="flex items-baseline gap-3 tabular-nums">
                      <span className="text-2xl font-semibold text-[#0F172A]">
                        ₹{medicine.finalPriceInr.toFixed(2)}
                      </span>
                      {medicine.discountPercent > 0 && (
                        <>
                          <span className="text-sm text-[#526071] line-through">
                            ₹{medicine.priceInr.toFixed(2)}
                          </span>
                          <span className="text-xs font-semibold text-[#1E8E68]">
                            {medicine.discountPercent}% off
                          </span>
                        </>
                      )}
                    </div>

                    <div className="text-xs text-[#526071]">
                      {medicine.stockQuantity > 0
                        ? `In stock (${medicine.stockQuantity} units available)`
                        : 'Currently out of stock'}
                      {' · '}
                      {medicine.prescriptionRequired ? 'Prescription required' : 'Over-the-counter'}
                    </div>

                    {medicine.prescriptionRequired && (
                      <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          Dispensed only after pharmacist review of a valid doctor prescription during checkout.
                        </span>
                      </div>
                    )}

                    <div className="flex gap-3 pt-1">
                      <button
                        type="button"
                        disabled={medicine.stockQuantity === 0}
                        onClick={() => onAddToCart(medicine.id)}
                        className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#0B5FA5] hover:bg-[#084980] text-white text-sm font-semibold rounded-xl cursor-pointer disabled:opacity-40 transition-colors"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        {medicine.stockQuantity > 0 ? 'Add to Cart' : 'Out of Stock'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(medicine.id)}
                        aria-label="Toggle wishlist"
                        className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                          isWishlisted
                            ? 'border-red-200 bg-red-50 text-red-600'
                            : 'border-slate-200 text-[#526071] hover:border-slate-300'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-8 pt-6 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                  <div>
                    <h3 className="font-semibold text-[#0F172A] mb-1.5">Overview</h3>
                    <p className="text-[#526071] leading-relaxed">{medicine.description}</p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#0F172A] mb-1.5">General guidance</h3>
                    <p className="text-[#526071] leading-relaxed">{medicine.usageGuidance}</p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#0F172A] mb-1.5">Safety warnings</h3>
                    <p className="text-[#526071] leading-relaxed">{medicine.warnings}</p>
                  </div>
                </div>

                {reviews.length > 0 && (
                  <div className="mt-8 pt-6 border-t border-slate-100">
                    <h3 className="text-sm font-semibold text-[#0F172A] mb-4">Verified Reviews</h3>
                    <div className="space-y-4">
                      {reviews.map((rev) => (
                        <div key={rev.id} className="bg-[#F5F7FA] rounded-xl p-4">
                          <div className="flex items-center justify-between text-xs text-[#526071]">
                            <span className="font-semibold text-[#0F172A]">
                              {rev.reviewerName} · {rev.reviewerCity}
                            </span>
                            <span className="inline-flex items-center gap-1 text-amber-600 tabular-nums">
                              <Star className="w-3.5 h-3.5 fill-current" />
                              {rev.rating}.0
                            </span>
                          </div>
                          <p className="text-sm font-medium text-[#0F172A] mt-1.5">{rev.title}</p>
                          <p className="text-xs text-[#526071] mt-1 leading-relaxed">{rev.comment}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

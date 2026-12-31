import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  FileText,
  Minus,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { Address, CartItem, Prescription, UserProfile } from '../types';
import { authFetch } from '../lib/firebase';
import { MedicineImage } from './MedicineImage';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  items: CartItem[];
  addresses: Address[];
  prescriptions: Prescription[];
  onSignIn: () => void;
  onUpdateQty: (medicineId: number, quantity: number) => void;
  onRemove: (medicineId: number) => void;
  onOpenPrescriptionUpload: () => void;
  onOrderSuccess: (orderNumber: string, paymentRef: string | null) => void;
  onAddressAdded: (address: Address) => void;
}

export function CartDrawer({
  isOpen,
  onClose,
  user,
  items,
  addresses,
  prescriptions,
  onSignIn,
  onUpdateQty,
  onRemove,
  onOpenPrescriptionUpload,
  onOrderSuccess,
  onAddressAdded,
}: CartDrawerProps) {
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountInr: number; description: string } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(addresses[0]?.id ?? null);
  const [selectedRxId, setSelectedRxId] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'cod'>('upi');
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick inline new address form
  const [addingAddress, setAddingAddress] = useState(false);
  const [newAddr, setNewAddr] = useState({
    label: 'Home',
    recipientName: user?.fullName ?? '',
    phone: user?.phone ?? '',
    streetLine1: '',
    city: 'Chennai',
    state: 'Tamil Nadu',
    postalCode: '',
  });

  const subtotal = Number(
    items.reduce((sum, i) => sum + i.medicine.finalPriceInr * i.quantity, 0).toFixed(2),
  );
  const discount = appliedCoupon ? Math.min(appliedCoupon.discountInr, subtotal) : 0;
  const afterDiscount = subtotal - discount;
  const deliveryFee = afterDiscount === 0 ? 0 : afterDiscount >= 499 ? 0 : 49;
  const total = Number((afterDiscount + deliveryFee).toFixed(2));

  const needsRx = items.some((i) => i.medicine.prescriptionRequired);
  const approvedPrescriptions = prescriptions.filter((p) => p.status === 'approved');
  const activeAddressId = selectedAddressId ?? addresses[0]?.id ?? null;

  async function applyCoupon() {
    setCouponError(null);
    if (!user) {
      onSignIn();
      return;
    }
    try {
      const res = await authFetch('/api/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code: couponInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not apply coupon.');
      setAppliedCoupon({
        code: data.coupon.code,
        discountInr: data.totals.discountInr,
        description: data.coupon.description,
      });
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon.');
    }
  }

  async function handleSaveAddress(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/addresses', {
        method: 'POST',
        body: JSON.stringify({ ...newAddr, isDefault: addresses.length === 0 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not save address.');
      onAddressAdded(data.address);
      setSelectedAddressId(data.address.id);
      setAddingAddress(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save address.');
    }
  }

  async function handlePlaceOrder() {
    setErrorMsg(null);
    if (!user) {
      onSignIn();
      return;
    }
    if (!activeAddressId) {
      setErrorMsg('Please select or add a delivery address.');
      return;
    }
    if (needsRx && !selectedRxId) {
      setErrorMsg('Select an approved pharmacist-verified prescription to order Rx medicines.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          addressId: activeAddressId,
          paymentMethod,
          couponCode: appliedCoupon?.code ?? null,
          prescriptionId: needsRx ? selectedRxId : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Order placement failed.');
      setAppliedCoupon(null);
      setCouponInput('');
      setStep('cart');
      onOrderSuccess(data.order.orderNumber, data.paymentReference ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">
                  {step === 'cart' ? 'Your Cart' : 'Checkout'}
                </h2>
                <p className="text-xs text-[#526071] tabular-nums">
                  {items.reduce((s, i) => s + i.quantity, 0)} item(s) · Free delivery over ₹499
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close cart"
                className="p-2 rounded-lg text-[#526071] hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {!user ? (
                <div className="py-12 text-center space-y-4">
                  <p className="text-sm text-[#526071]">
                    Sign in to save items in your cart, attach prescriptions, and place orders securely.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="px-5 py-2.5 bg-[#0B5FA5] hover:bg-[#084980] text-white text-sm font-medium rounded-xl cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              ) : items.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-base font-semibold text-[#0F172A]">Your cart is empty</p>
                  <p className="text-sm text-[#526071]">
                    Explore our verified medicine catalogue or ask ODA for help finding a product.
                  </p>
                </div>
              ) : step === 'cart' ? (
                <>
                  {/* Rx warning if applicable */}
                  {needsRx && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex gap-2.5">
                      <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                      <div>
                        <p className="font-semibold">Prescription required</p>
                        <p className="mt-0.5 leading-relaxed">
                          One or more items need pharmacist verification. An approved prescription is required before placing the order.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Line items */}
                  <div className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <div key={item.id} className="py-4 flex gap-3.5 items-start">
                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 shrink-0">
                          <MedicineImage src={item.medicine.imageUrl} alt={item.medicine.name} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-[#0F172A] leading-snug">
                              {item.medicine.name}
                            </p>
                            <button
                              type="button"
                              onClick={() => onRemove(item.medicineId)}
                              aria-label="Remove item"
                              className="text-slate-400 hover:text-red-600 cursor-pointer p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-xs text-[#526071] mt-0.5">
                            {item.medicine.packSize}
                            {item.medicine.prescriptionRequired ? ' · Rx required' : ''}
                          </p>
                          <div className="flex items-center justify-between mt-3">
                            <div className="inline-flex items-center border border-slate-200 rounded-lg">
                              <button
                                type="button"
                                onClick={() => onUpdateQty(item.medicineId, item.quantity - 1)}
                                className="p-1.5 hover:bg-slate-100 cursor-pointer"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-3 text-xs font-semibold tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => onUpdateQty(item.medicineId, item.quantity + 1)}
                                className="p-1.5 hover:bg-slate-100 cursor-pointer"
                                aria-label="Increase quantity"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <span className="text-sm font-semibold text-[#0F172A] tabular-nums">
                              ₹{(item.medicine.finalPriceInr * item.quantity).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Coupon */}
                  <div className="pt-2 border-t border-slate-100">
                    <label className="text-xs font-medium text-[#526071] block mb-2">
                      Coupon code (try WELCOME10, WELLNESS50, CARE15)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Enter code"
                        className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#0B5FA5]/25 focus:border-[#0B5FA5]"
                      />
                      <button
                        type="button"
                        onClick={applyCoupon}
                        className="px-4 py-2 bg-[#EAF3FA] text-[#0B5FA5] hover:bg-[#0B5FA5] hover:text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                    {couponError && <p className="text-xs text-red-600 mt-1.5">{couponError}</p>}
                    {appliedCoupon && (
                      <div className="flex items-center justify-between text-xs text-[#1E8E68] mt-1.5">
                        <span className="flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {appliedCoupon.code} applied (−₹{appliedCoupon.discountInr.toFixed(2)})
                        </span>
                        <button
                          type="button"
                          onClick={() => setAppliedCoupon(null)}
                          className="underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-5">
                  <button
                    type="button"
                    onClick={() => setStep('cart')}
                    className="text-xs font-medium text-[#0B5FA5] hover:underline cursor-pointer"
                  >
                    Back to cart summary
                  </button>

                  {/* Delivery Address */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#0F172A]">Delivery Address</h3>
                      <button
                        type="button"
                        onClick={() => setAddingAddress((v) => !v)}
                        className="text-xs font-medium text-[#0B5FA5] hover:underline cursor-pointer"
                      >
                        {addingAddress ? 'Cancel' : '+ Add new'}
                      </button>
                    </div>

                    {addingAddress ? (
                      <form onSubmit={handleSaveAddress} className="space-y-2.5 bg-[#F5F7FA] p-3.5 rounded-xl">
                        <input
                          required
                          placeholder="Full name"
                          value={newAddr.recipientName}
                          onChange={(e) => setNewAddr({ ...newAddr, recipientName: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                        />
                        <input
                          required
                          placeholder="Phone number"
                          value={newAddr.phone}
                          onChange={(e) => setNewAddr({ ...newAddr, phone: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                        />
                        <input
                          required
                          placeholder="Street address"
                          value={newAddr.streetLine1}
                          onChange={(e) => setNewAddr({ ...newAddr, streetLine1: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            required
                            placeholder="City"
                            value={newAddr.city}
                            onChange={(e) => setNewAddr({ ...newAddr, city: e.target.value })}
                            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                          />
                          <input
                            required
                            placeholder="6-digit PIN"
                            value={newAddr.postalCode}
                            onChange={(e) => setNewAddr({ ...newAddr, postalCode: e.target.value })}
                            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm tabular-nums"
                          />
                        </div>
                        <button
                          type="submit"
                          className="w-full py-2 bg-[#0B5FA5] text-white text-sm font-medium rounded-lg cursor-pointer"
                        >
                          Save Address
                        </button>
                      </form>
                    ) : addresses.length === 0 ? (
                      <p className="text-xs text-[#526071] bg-[#F5F7FA] p-3 rounded-xl">
                        No saved address yet. Click &ldquo;+ Add new&rdquo; above to add delivery details.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {addresses.map((addr) => (
                          <label
                            key={addr.id}
                            className={`block p-3 rounded-xl border cursor-pointer text-xs transition-colors ${
                              activeAddressId === addr.id
                                ? 'border-[#0B5FA5] bg-[#EAF3FA]/60'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="radio"
                              name="address"
                              checked={activeAddressId === addr.id}
                              onChange={() => setSelectedAddressId(addr.id)}
                              className="sr-only"
                            />
                            <div className="font-semibold text-[#0F172A]">
                              {addr.label} · {addr.recipientName}
                            </div>
                            <div className="text-[#526071] mt-0.5">
                              {addr.streetLine1}, {addr.city}, {addr.state} – {addr.postalCode}
                            </div>
                            <div className="text-[#526071] mt-0.5 tabular-nums">{addr.phone}</div>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Prescription Gate */}
                  {needsRx && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[#0F172A]">Approved Prescription (Required)</h3>
                        <button
                          type="button"
                          onClick={onOpenPrescriptionUpload}
                          className="text-xs font-medium text-[#0B5FA5] hover:underline cursor-pointer"
                        >
                          Upload Rx
                        </button>
                      </div>
                      {approvedPrescriptions.length === 0 ? (
                        <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-xl text-xs text-amber-900 space-y-2">
                          <p>
                            No approved prescription is on file yet. Upload your prescription and wait for pharmacist verification before ordering Rx items.
                          </p>
                          <button
                            type="button"
                            onClick={onOpenPrescriptionUpload}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5FA5] hover:underline cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Go to Prescription Upload
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {approvedPrescriptions.map((rx) => (
                            <label
                              key={rx.id}
                              className={`block p-3 rounded-xl border cursor-pointer text-xs ${
                                selectedRxId === rx.id
                                  ? 'border-[#1E8E68] bg-[#E8F5F0]'
                                  : 'border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <input
                                type="radio"
                                name="prescription"
                                checked={selectedRxId === rx.id}
                                onChange={() => setSelectedRxId(rx.id)}
                                className="sr-only"
                              />
                              <div className="font-semibold text-[#0F172A]">
                                {rx.referenceCode} · Dr. {rx.doctorName}
                              </div>
                              <div className="text-[#526071] mt-0.5">
                                Patient: {rx.patientName} · Approved until {rx.validUntil}
                              </div>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Payment Method */}
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Payment Method (Razorpay Test Mode)
                    </h3>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'upi' as const, label: 'UPI' },
                        { id: 'card' as const, label: 'Card' },
                        { id: 'cod' as const, label: 'COD' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPaymentMethod(opt.id)}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                            paymentMethod === opt.id
                              ? 'border-[#0B5FA5] bg-[#EAF3FA] text-[#0B5FA5]'
                              : 'border-slate-200 text-[#526071] hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs">
                  {errorMsg}
                </div>
              )}
            </div>

            {/* Footer Totals */}
            {user && items.length > 0 && (
              <div className="px-6 py-4 border-t border-slate-200 bg-[#F8FAFC] space-y-3">
                <div className="space-y-1.5 text-xs text-[#526071]">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="tabular-nums text-[#0F172A]">₹{subtotal.toFixed(2)}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-[#1E8E68]">
                      <span>Coupon discount</span>
                      <span className="tabular-nums">−₹{discount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Delivery</span>
                    <span className="tabular-nums text-[#0F172A]">
                      {deliveryFee === 0 ? 'Free' : `₹${deliveryFee.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-semibold text-[#0F172A]">
                    <span>Total</span>
                    <span className="tabular-nums">₹{total.toFixed(2)}</span>
                  </div>
                </div>

                {step === 'cart' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setStep('checkout');
                    }}
                    className="w-full py-3 bg-[#0B5FA5] hover:bg-[#084980] text-white text-sm font-semibold rounded-xl cursor-pointer transition-colors"
                  >
                    Proceed to Checkout
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePlaceOrder}
                    disabled={submitting}
                    className="w-full py-3 bg-[#1E8E68] hover:bg-[#177253] text-white text-sm font-semibold rounded-xl cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {submitting
                      ? 'Processing order...'
                      : paymentMethod === 'cod'
                        ? `Confirm Cash on Delivery · ₹${total.toFixed(2)}`
                        : `Pay securely (Test Mode) · ₹${total.toFixed(2)}`}
                  </button>
                )}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

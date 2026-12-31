import { useEffect, useState } from 'react';
import {
  CreditCard,
  Eye,
  FileText,
  Heart,
  MapPin,
  MessageSquare,
  Package,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import type {
  Address,
  Medicine,
  OdaConversationSummary,
  OdaMessage,
  Order,
  PaymentRecord,
  Prescription,
  UserProfile,
} from '../types';
import { authFetch } from '../lib/firebase';
import { MedicineImage } from './MedicineImage';

type CustomerTab =
  | 'profile'
  | 'orders'
  | 'prescriptions'
  | 'addresses'
  | 'wishlist'
  | 'payments'
  | 'oda';

interface CustomerDashboardProps {
  user: UserProfile;
  initialTab?: CustomerTab;
  orders: Order[];
  prescriptions: Prescription[];
  addresses: Address[];
  wishlist: Medicine[];
  onRefresh: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onAddToCart: (medicineId: number) => void;
  onToggleWishlist: (medicineId: number) => void;
  onResumeOdaChat: (sessionKey: string, messages: OdaMessage[]) => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  packed: 'Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const RX_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  pending: { label: 'Pending review', color: 'text-amber-700' },
  under_review: { label: 'Under review', color: 'text-[#0B5FA5]' },
  approved: { label: 'Approved', color: 'text-[#1E8E68]' },
  rejected: { label: 'Rejected', color: 'text-red-700' },
};

export function CustomerDashboard({
  user,
  initialTab = 'orders',
  orders,
  prescriptions,
  addresses,
  wishlist,
  onRefresh,
  onProfileUpdated,
  onAddToCart,
  onToggleWishlist,
  onResumeOdaChat,
  onToast,
}: CustomerDashboardProps) {
  const [tab, setTab] = useState<CustomerTab>(initialTab);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [conversations, setConversations] = useState<OdaConversationSummary[]>([]);

  // Profile form
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [preferredLanguage, setPreferredLanguage] = useState<'en' | 'ta'>(user.preferredLanguage);
  const [savingProfile, setSavingProfile] = useState(false);

  // Prescription upload form
  const [patientName, setPatientName] = useState(user.fullName);
  const [doctorName, setDoctorName] = useState('');
  const [rxNotes, setRxNotes] = useState('');
  const [rxFile, setRxFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    dataUrl: string;
  } | null>(null);
  const [uploadingRx, setUploadingRx] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<{ url: string; mime: string; name: string } | null>(null);

  // Address form
  const [addrForm, setAddrForm] = useState({
    label: 'Home',
    recipientName: user.fullName,
    phone: user.phone ?? '',
    streetLine1: '',
    streetLine2: '',
    city: 'Chennai',
    state: 'Tamil Nadu',
    postalCode: '',
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab === 'payments') {
      authFetch('/api/payments')
        .then((r) => r.json())
        .then((d) => setPayments(Array.isArray(d.payments) ? d.payments : []))
        .catch(() => {});
    }
    if (tab === 'oda') {
      authFetch('/api/oda/conversations')
        .then((r) => r.json())
        .then((d) => setConversations(Array.isArray(d.conversations) ? d.conversations : []))
        .catch(() => {});
    }
  }, [tab]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      onToast('Only JPG, PNG, and PDF files are supported.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onToast('File must be smaller than 5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRxFile({
          name: file.name,
          mimeType: file.type,
          size: file.size,
          dataUrl: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleUploadRx(e: React.FormEvent) {
    e.preventDefault();
    if (!rxFile) {
      onToast('Please choose a JPG, PNG, or PDF prescription file.', 'error');
      return;
    }
    setUploadingRx(true);
    try {
      const res = await authFetch('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          patientName,
          doctorName,
          fileName: rxFile.name,
          mimeType: rxFile.mimeType,
          fileSizeBytes: rxFile.size,
          fileDataUrl: rxFile.dataUrl,
          notes: rxNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Upload failed.');
      setDoctorName('');
      setRxNotes('');
      setRxFile(null);
      onToast('Prescription submitted for pharmacist review.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploadingRx(false);
    }
  }

  async function viewRxFile(id: number) {
    try {
      const res = await authFetch(`/api/prescriptions/${id}/file`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not load file.');
      setPreviewUrl({ url: data.fileDataUrl, mime: data.mimeType, name: data.fileName });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to preview file.', 'error');
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await authFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone: phone || null, preferredLanguage }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not update profile.');
      onProfileUpdated(data.user);
      onToast('Profile preferences saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAddAddress(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/addresses', {
        method: 'POST',
        body: JSON.stringify({ ...addrForm, isDefault: addresses.length === 0 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to add address.');
      setAddrForm({ ...addrForm, streetLine1: '', streetLine2: '', postalCode: '' });
      onToast('Address saved.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save address.', 'error');
    }
  }

  async function handleDeleteAddress(id: number) {
    try {
      await authFetch(`/api/addresses/${id}`, { method: 'DELETE' });
      onToast('Address removed.');
      onRefresh();
    } catch {
      onToast('Could not remove address.', 'error');
    }
  }

  async function openConversation(conv: OdaConversationSummary) {
    try {
      const res = await authFetch(`/api/oda/conversations/${conv.id}/messages`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not open conversation.');
      onResumeOdaChat(conv.sessionKey, data.messages);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load chat history.', 'error');
    }
  }

  const navItems: Array<{ id: CustomerTab; label: string; icon: typeof User }> = [
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'prescriptions', label: 'Prescriptions', icon: FileText },
    { id: 'addresses', label: 'Addresses', icon: MapPin },
    { id: 'wishlist', label: 'Wishlist', icon: Heart },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'oda', label: 'ODA History', icon: MessageSquare },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8">
        <p className="text-xs text-[#526071]">Customer account · {user.email}</p>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#0F172A] mt-1">
          Welcome back, {user.fullName}
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-8 items-start">
        {/* Sidebar */}
        <nav className="bg-white border border-slate-200 rounded-2xl p-2 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === id
                  ? 'bg-[#EAF3FA] text-[#0B5FA5]'
                  : 'text-[#526071] hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </button>
          ))}
        </nav>

        {/* Main Panel */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 min-h-[420px]">
          {tab === 'orders' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[#0F172A]">Order History</h2>
                <span className="text-xs text-[#526071] tabular-nums">{orders.length} order(s)</span>
              </div>
              {orders.length === 0 ? (
                <p className="text-sm text-[#526071] py-12 text-center">
                  You have not placed any orders yet. Add medicines from the catalogue to get started.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {orders.map((ord) => (
                    <div key={ord.id} className="py-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A] tabular-nums font-mono">
                            {ord.orderNumber}
                          </p>
                          <p className="text-xs text-[#526071] mt-0.5 tabular-nums">
                            {new Date(ord.createdAt).toLocaleDateString('en-IN')} ·{' '}
                            {ORDER_STATUS_LABEL[ord.status] ?? ord.status} · Payment: {ord.paymentStatus}
                            {ord.trackingNumber ? ` · Tracking ${ord.trackingNumber}` : ''}
                          </p>
                        </div>
                        <span className="text-base font-semibold text-[#0F172A] tabular-nums">
                          ₹{ord.totalInr.toFixed(2)}
                        </span>
                      </div>
                      {ord.items && ord.items.length > 0 && (
                        <div className="text-xs text-[#526071] flex flex-wrap gap-x-4 gap-y-1">
                          {ord.items.map((item) => (
                            <span key={item.id}>
                              {item.medicineNameSnapshot} × {item.quantity}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'prescriptions' && (
            <div className="space-y-8">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">Upload Prescription</h2>
                <p className="text-xs text-[#526071] mt-1">
                  Supported formats: JPG, PNG, PDF (max 5 MB). Stored privately and accessible only to you and licensed pharmacists.
                </p>
                <form onSubmit={handleUploadRx} className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    required
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="Patient full name"
                    className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0B5FA5]/25 focus:border-[#0B5FA5]"
                  />
                  <input
                    required
                    value={doctorName}
                    onChange={(e) => setDoctorName(e.target.value)}
                    placeholder="Prescribing doctor name"
                    className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0B5FA5]/25 focus:border-[#0B5FA5]"
                  />
                  <input
                    value={rxNotes}
                    onChange={(e) => setRxNotes(e.target.value)}
                    placeholder="Optional notes for the pharmacist"
                    className="sm:col-span-2 px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0B5FA5]/25 focus:border-[#0B5FA5]"
                  />
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#EAF3FA] text-[#0B5FA5] hover:bg-[#dcebfa] text-sm font-medium rounded-xl cursor-pointer transition-colors">
                      <Upload className="w-4 h-4" />
                      {rxFile ? rxFile.name : 'Choose JPG, PNG, or PDF'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,application/pdf"
                        onChange={handleFileChange}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={uploadingRx || !rxFile}
                      className="px-5 py-2.5 bg-[#0B5FA5] hover:bg-[#084980] text-white text-sm font-medium rounded-xl cursor-pointer disabled:opacity-40 transition-colors"
                    >
                      {uploadingRx ? 'Uploading...' : 'Submit for Review'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="pt-6 border-t border-slate-100">
                <h3 className="text-base font-semibold text-[#0F172A] mb-4">Your Prescriptions</h3>
                {prescriptions.length === 0 ? (
                  <p className="text-sm text-[#526071]">No prescriptions uploaded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {prescriptions.map((rx) => {
                      const statusMeta = RX_STATUS_LABEL[rx.status] ?? {
                        label: rx.status,
                        color: 'text-[#526071]',
                      };
                      return (
                        <div key={rx.id} className="py-4 flex flex-wrap items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0F172A] font-mono tabular-nums">
                              {rx.referenceCode}
                            </p>
                            <p className="text-xs text-[#526071] mt-0.5">
                              Patient: {rx.patientName} · Dr. {rx.doctorName} · {rx.fileName}
                            </p>
                            <p className={`text-xs font-medium mt-1 ${statusMeta.color}`}>
                              {statusMeta.label}
                              {rx.validUntil ? ` · Valid until ${rx.validUntil}` : ''}
                            </p>
                            {rx.rejectionReason && (
                              <p className="text-xs text-red-700 mt-1">
                                Reason: {rx.rejectionReason}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => viewRxFile(rx.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Preview
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {previewUrl && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                  <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-[#0F172A] truncate">{previewUrl.name}</h4>
                      <button
                        type="button"
                        onClick={() => setPreviewUrl(null)}
                        className="text-xs font-medium text-[#0B5FA5] cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    {previewUrl.mime === 'application/pdf' ? (
                      <iframe src={previewUrl.url} title={previewUrl.name} className="w-full h-96 rounded-xl border border-slate-200" />
                    ) : (
                      <img src={previewUrl.url} alt={previewUrl.name} className="max-h-96 mx-auto rounded-xl object-contain" />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'addresses' && (
            <div className="space-y-6">
              <h2 className="text-lg font-semibold text-[#0F172A]">Saved Addresses</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {addresses.map((addr) => (
                  <div key={addr.id} className="border border-slate-200 rounded-xl p-4 flex justify-between gap-3">
                    <div className="text-xs space-y-1">
                      <p className="text-sm font-semibold text-[#0F172A]">
                        {addr.label} · {addr.recipientName}
                      </p>
                      <p className="text-[#526071]">{addr.streetLine1}</p>
                      <p className="text-[#526071]">
                        {addr.city}, {addr.state} – {addr.postalCode}
                      </p>
                      <p className="text-[#526071] tabular-nums">{addr.phone}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAddress(addr.id)}
                      aria-label="Delete address"
                      className="text-slate-400 hover:text-red-600 p-1 h-fit cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <form onSubmit={handleAddAddress} className="pt-6 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <input
                  required
                  value={addrForm.label}
                  onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}
                  placeholder="Label (Home / Office)"
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
                <input
                  required
                  value={addrForm.recipientName}
                  onChange={(e) => setAddrForm({ ...addrForm, recipientName: e.target.value })}
                  placeholder="Recipient name"
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
                <input
                  required
                  value={addrForm.phone}
                  onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                  placeholder="Phone number"
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
                <input
                  required
                  value={addrForm.postalCode}
                  onChange={(e) => setAddrForm({ ...addrForm, postalCode: e.target.value })}
                  placeholder="6-digit PIN code"
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm tabular-nums"
                />
                <input
                  required
                  value={addrForm.streetLine1}
                  onChange={(e) => setAddrForm({ ...addrForm, streetLine1: e.target.value })}
                  placeholder="Street address"
                  className="sm:col-span-2 px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
                <input
                  required
                  value={addrForm.city}
                  onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                  placeholder="City"
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
                <input
                  required
                  value={addrForm.state}
                  onChange={(e) => setAddrForm({ ...addrForm, state: e.target.value })}
                  placeholder="State"
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 sm:w-fit px-5 py-2.5 bg-[#0B5FA5] text-white text-sm font-medium rounded-xl cursor-pointer"
                >
                  Save Address
                </button>
              </form>
            </div>
          )}

          {tab === 'wishlist' && (
            <div className="space-y-5">
              <h2 className="text-lg font-semibold text-[#0F172A]">Saved Wishlist</h2>
              {wishlist.length === 0 ? (
                <p className="text-sm text-[#526071] py-10 text-center">No saved items yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {wishlist.map((med) => (
                    <div key={med.id} className="border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                      <div className="aspect-[4/3] bg-[#F5F7FA]">
                        <MedicineImage src={med.imageUrl} alt={med.name} />
                      </div>
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A]">{med.name}</p>
                          <p className="text-xs text-[#526071] mt-0.5 tabular-nums">
                            ₹{med.finalPriceInr.toFixed(2)}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => onAddToCart(med.id)}
                            className="flex-1 py-2 bg-[#0B5FA5] text-white text-xs font-medium rounded-lg cursor-pointer"
                          >
                            Add to Cart
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleWishlist(med.id)}
                            className="px-3 py-2 border border-slate-200 text-xs rounded-lg cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'payments' && (
            <div className="space-y-5">
              <h2 className="text-lg font-semibold text-[#0F172A]">Payment History</h2>
              {payments.length === 0 ? (
                <p className="text-sm text-[#526071] py-10 text-center">No payments recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-[#526071]">
                        <th className="py-2.5 pr-4 font-medium">Order</th>
                        <th className="py-2.5 pr-4 font-medium">Method</th>
                        <th className="py-2.5 pr-4 font-medium">Reference</th>
                        <th className="py-2.5 pr-4 font-medium">Status</th>
                        <th className="py-2.5 font-medium text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 pr-4 font-mono text-xs">{p.orderNumber}</td>
                          <td className="py-3 pr-4 uppercase text-xs">{p.method}</td>
                          <td className="py-3 pr-4 text-xs text-[#526071] font-mono">
                            {p.providerPaymentId ?? 'Cash on Delivery'}
                          </td>
                          <td className="py-3 pr-4 text-xs capitalize">{p.status}</td>
                          <td className="py-3 text-right font-semibold">₹{p.amountInr.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'oda' && (
            <div className="space-y-5">
              <h2 className="text-lg font-semibold text-[#0F172A]">ODA Conversation History</h2>
              {conversations.length === 0 ? (
                <p className="text-sm text-[#526071] py-10 text-center">
                  Start a chat with ODA to see your saved consultation history here.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {conversations.map((conv) => (
                    <div key={conv.id} className="py-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#0F172A]">{conv.title}</p>
                        <p className="text-xs text-[#526071] mt-0.5 tabular-nums">
                          {conv.language === 'ta' ? 'Tamil / EN' : 'English'} ·{' '}
                          {new Date(conv.updatedAt).toLocaleString('en-IN')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openConversation(conv)}
                        className="px-3.5 py-2 text-xs font-medium text-[#0B5FA5] bg-[#EAF3FA] hover:bg-[#dcebfa] rounded-lg cursor-pointer"
                      >
                        Open chat
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'profile' && (
            <form onSubmit={saveProfile} className="max-w-lg space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">Profile &amp; Preferences</h2>
                <p className="text-xs text-[#526071] mt-1">
                  Account secured by Google Sign-In. Passwords are managed in your Google account settings.
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#526071]">Full Name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#526071]">Phone Number</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#526071]">ODA Assistant Language</label>
                <select
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value as 'en' | 'ta')}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-white"
                >
                  <option value="en">English</option>
                  <option value="ta">தமிழ் (Tamil &amp; English)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2.5 bg-[#0B5FA5] hover:bg-[#084980] text-white text-sm font-medium rounded-xl cursor-pointer disabled:opacity-50"
              >
                {savingProfile ? 'Saving...' : 'Save Preferences'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

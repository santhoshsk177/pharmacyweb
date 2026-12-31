import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Archive,
  ClipboardList,
  Eye,
  FileCheck,
  LayoutDashboard,
  Pill,
  Plus,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  AdminOverview,
  AuditLogRow,
  Category,
  Medicine,
  Order,
  Prescription,
} from '../types';
import { authFetch } from '../lib/firebase';

type AdminTab = 'overview' | 'medicines' | 'prescriptions' | 'orders' | 'customers' | 'reports' | 'audit';

interface AdminDashboardProps {
  categories: Category[];
  onCatalogChanged: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

interface CustomerSummary {
  id: number;
  email: string;
  fullName: string;
  role: string;
  orderCount: number;
  totalSpentInr: number;
  createdAt: string;
}

export function AdminDashboard({ categories, onCatalogChanged, onToast }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [adminMeds, setAdminMeds] = useState<Medicine[]>([]);
  const [rxQueue, setRxQueue] = useState<Prescription[]>([]);
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [previewRx, setPreviewRx] = useState<{ url: string; mime: string; name: string } | null>(null);
  const [rejectDraft, setRejectDraft] = useState<{ id: number; reason: string } | null>(null);

  // Add Medicine form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newMed, setNewMed] = useState({
    sku: '',
    name: '',
    brandName: '',
    genericName: '',
    categoryId: categories[0]?.id ?? 1,
    description: '',
    manufacturer: '',
    priceInr: '99',
    discountPercent: '0',
    stockQuantity: '50',
    expiryDate: '2028-06-30',
    batchNumber: 'SC26NEW1',
    prescriptionRequired: false,
  });

  const loadTabData = useCallback(async (activeTab: AdminTab) => {
    setLoading(true);
    try {
      if (activeTab === 'overview' || activeTab === 'reports') {
        const res = await authFetch('/api/admin/overview');
        if (res.ok) setOverview(await res.json());
      } else if (activeTab === 'medicines') {
        const res = await authFetch('/api/admin/medicines');
        if (res.ok) {
          const d = await res.json();
          setAdminMeds(d.medicines ?? []);
        }
      } else if (activeTab === 'prescriptions') {
        const res = await authFetch('/api/admin/prescriptions');
        if (res.ok) {
          const d = await res.json();
          setRxQueue(d.prescriptions ?? []);
        }
      } else if (activeTab === 'orders') {
        const res = await authFetch('/api/admin/orders');
        if (res.ok) {
          const d = await res.json();
          setAllOrders(d.orders ?? []);
        }
      } else if (activeTab === 'customers') {
        const res = await authFetch('/api/admin/customers');
        if (res.ok) {
          const d = await res.json();
          setCustomers(d.customers ?? []);
        }
      } else if (activeTab === 'audit') {
        const res = await authFetch('/api/admin/audit-logs');
        if (res.ok) {
          const d = await res.json();
          setLogs(d.logs ?? []);
        }
      }
    } catch {
      onToast('Could not load dashboard section.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadTabData(tab);
  }, [tab, loadTabData]);

  async function handleCreateMedicine(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/admin/medicines', {
        method: 'POST',
        body: JSON.stringify({
          ...newMed,
          categoryId: Number(newMed.categoryId),
          priceInr: Number(newMed.priceInr),
          discountPercent: Number(newMed.discountPercent),
          stockQuantity: Number(newMed.stockQuantity),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to add medicine.');
      setShowAddForm(false);
      setNewMed({ ...newMed, sku: '', name: '', brandName: '', genericName: '', description: '' });
      onToast('Medicine added to live catalogue.');
      loadTabData('medicines');
      onCatalogChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Add failed.', 'error');
    }
  }

  async function adjustStock(med: Medicine, delta: number) {
    const nextQty = Math.max(0, med.stockQuantity + delta);
    try {
      const res = await authFetch(`/api/admin/medicines/${med.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stockQuantity: nextQty }),
      });
      if (!res.ok) throw new Error('Stock update failed.');
      onToast(`Updated stock for ${med.name}.`);
      loadTabData('medicines');
      onCatalogChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  }

  async function archiveMedicine(med: Medicine) {
    try {
      await authFetch(`/api/admin/medicines/${med.id}`, { method: 'DELETE' });
      onToast(`Archived ${med.name}.`);
      loadTabData('medicines');
      onCatalogChanged();
    } catch {
      onToast('Archive failed.', 'error');
    }
  }

  async function updateOrderStatus(orderId: number, status: string) {
    try {
      const res = await authFetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Order update failed.');
      onToast('Order status updated.');
      loadTabData('orders');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  }

  async function reviewPrescription(id: number, status: 'under_review' | 'approved' | 'rejected', rejectionReason?: string) {
    try {
      const res = await authFetch(`/api/admin/prescriptions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, rejectionReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Review failed.');
      setRejectDraft(null);
      onToast(`Prescription marked as ${status.replace('_', ' ')}.`);
      loadTabData('prescriptions');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Review failed.', 'error');
    }
  }

  async function openRxPreview(id: number) {
    try {
      const res = await authFetch(`/api/prescriptions/${id}/file`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Unable to preview file.');
      setPreviewRx({ url: data.fileDataUrl, mime: data.mimeType, name: data.fileName });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Preview failed.', 'error');
    }
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'prescriptions', label: 'Prescriptions', icon: FileCheck },
    { id: 'medicines', label: 'Medicines', icon: Pill },
    { id: 'orders', label: 'Orders', icon: ClipboardList },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'reports', label: 'Reports', icon: AlertTriangle },
    { id: 'audit', label: 'Audit Logs', icon: ShieldCheck },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#526071]">Pharmacy administration · Role-verified access</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#0F172A] mt-1">
            Admin &amp; Pharmacist Console
          </h1>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-8 items-start">
        <nav className="bg-white border border-slate-200 rounded-2xl p-2 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === id
                  ? 'bg-[#0B5FA5] text-white'
                  : 'text-[#526071] hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </button>
          ))}
        </nav>

        <section className="space-y-6 min-w-0">
          {loading && !overview && tab === 'overview' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-[#526071]">
              Loading pharmacy metrics...
            </div>
          ) : tab === 'overview' && overview ? (
            <>
              {/* KPI grid */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Sales', value: `₹${overview.metrics.totalSalesInr.toLocaleString('en-IN')}` },
                  { label: 'Total Orders', value: overview.metrics.totalOrders },
                  { label: 'Pending Prescriptions', value: overview.metrics.pendingPrescriptionsCount },
                  { label: 'Low Stock Alerts', value: overview.metrics.lowStockCount },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white border border-slate-200 rounded-2xl p-5">
                    <p className="text-xs text-[#526071]">{kpi.label}</p>
                    <p className="text-2xl font-semibold text-[#0F172A] mt-2 tabular-nums">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Revenue Chart */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h2 className="text-base font-semibold text-[#0F172A] mb-4">7-Day Revenue (INR)</h2>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.salesSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#526071' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#526071' }} />
                      <Tooltip />
                      <Bar dataKey="revenue" fill="#0B5FA5" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Recent orders */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 overflow-x-auto">
                <h2 className="text-base font-semibold text-[#0F172A] mb-4">Recent Orders</h2>
                {overview.recentOrders.length === 0 ? (
                  <p className="text-sm text-[#526071]">No orders placed yet.</p>
                ) : (
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-[#526071]">
                        <th className="py-2 pr-4 font-medium">Order</th>
                        <th className="py-2 pr-4 font-medium">Status</th>
                        <th className="py-2 pr-4 font-medium">Payment</th>
                        <th className="py-2 font-medium text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {overview.recentOrders.map((o) => (
                        <tr key={o.id}>
                          <td className="py-3 pr-4 font-mono text-xs">{o.orderNumber}</td>
                          <td className="py-3 pr-4 text-xs capitalize">{o.status.replace('_', ' ')}</td>
                          <td className="py-3 pr-4 text-xs capitalize">{o.paymentStatus}</td>
                          <td className="py-3 text-right font-semibold">₹{o.totalInr.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          ) : tab === 'medicines' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-[#0F172A]">Medicine Inventory &amp; Expiry</h2>
                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B5FA5] text-white text-xs font-medium rounded-xl cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {showAddForm ? 'Cancel' : 'Add Medicine'}
                </button>
              </div>

              {showAddForm && (
                <form onSubmit={handleCreateMedicine} className="bg-[#F5F7FA] p-4 rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input required placeholder="SKU (e.g. SC-MED-201)" value={newMed.sku} onChange={(e) => setNewMed({ ...newMed, sku: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm" />
                  <input required placeholder="Medicine name" value={newMed.name} onChange={(e) => setNewMed({ ...newMed, name: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm" />
                  <input required placeholder="Brand name" value={newMed.brandName} onChange={(e) => setNewMed({ ...newMed, brandName: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm" />
                  <input required placeholder="Generic name" value={newMed.genericName} onChange={(e) => setNewMed({ ...newMed, genericName: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm" />
                  <input required placeholder="Manufacturer" value={newMed.manufacturer} onChange={(e) => setNewMed({ ...newMed, manufacturer: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm" />
                  <select value={newMed.categoryId} onChange={(e) => setNewMed({ ...newMed, categoryId: Number(e.target.value) })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm">
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <input required type="number" step="0.01" placeholder="Price INR" value={newMed.priceInr} onChange={(e) => setNewMed({ ...newMed, priceInr: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm tabular-nums" />
                  <input required type="number" placeholder="Stock qty" value={newMed.stockQuantity} onChange={(e) => setNewMed({ ...newMed, stockQuantity: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm tabular-nums" />
                  <input required type="date" value={newMed.expiryDate} onChange={(e) => setNewMed({ ...newMed, expiryDate: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm tabular-nums" />
                  <input required placeholder="Description" value={newMed.description} onChange={(e) => setNewMed({ ...newMed, description: e.target.value })} className="sm:col-span-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm" />
                  <label className="flex items-center gap-2 text-xs text-[#0F172A]">
                    <input type="checkbox" checked={newMed.prescriptionRequired} onChange={(e) => setNewMed({ ...newMed, prescriptionRequired: e.target.checked })} />
                    Prescription required (Rx)
                  </label>
                  <button type="submit" className="sm:col-span-3 sm:w-fit px-5 py-2 bg-[#1E8E68] text-white text-sm font-medium rounded-lg cursor-pointer">
                    Save Medicine
                  </button>
                </form>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-[#526071]">
                      <th className="py-2.5 pr-4 font-medium">Medicine</th>
                      <th className="py-2.5 pr-4 font-medium">Rx</th>
                      <th className="py-2.5 pr-4 font-medium">Batch / Expiry</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Price</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Stock</th>
                      <th className="py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {adminMeds.map((med) => (
                      <tr key={med.id} className={med.isActive ? '' : 'opacity-45'}>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-[#0F172A]">{med.name}</p>
                          <p className="text-xs text-[#526071]">{med.sku} · {med.brandName}</p>
                        </td>
                        <td className="py-3 pr-4 text-xs">{med.prescriptionRequired ? 'Rx' : 'OTC'}</td>
                        <td className="py-3 pr-4 text-xs text-[#526071] font-mono">
                          {med.batchNumber} · {med.expiryDate}
                        </td>
                        <td className="py-3 pr-4 text-right font-medium">₹{med.finalPriceInr.toFixed(2)}</td>
                        <td className="py-3 pr-4 text-right">
                          <span className={med.stockQuantity <= med.reorderThreshold ? 'text-amber-700 font-semibold' : ''}>
                            {med.stockQuantity}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => adjustStock(med, 10)} className="px-2 py-1 text-xs bg-[#EAF3FA] text-[#0B5FA5] rounded cursor-pointer">+10</button>
                            <button type="button" onClick={() => adjustStock(med, -5)} className="px-2 py-1 text-xs bg-slate-100 text-[#0F172A] rounded cursor-pointer">-5</button>
                            {med.isActive && (
                              <button type="button" onClick={() => archiveMedicine(med)} title="Archive" className="p-1 text-slate-400 hover:text-red-600 cursor-pointer">
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : tab === 'prescriptions' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <h2 className="text-lg font-semibold text-[#0F172A]">Pharmacist Prescription Queue</h2>
              {rxQueue.length === 0 ? (
                <p className="text-sm text-[#526071] py-8 text-center">No prescriptions submitted yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {rxQueue.map((rx) => (
                    <div key={rx.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A] font-mono">
                            {rx.referenceCode} · <span className="font-sans font-normal capitalize">{rx.status.replace('_', ' ')}</span>
                          </p>
                          <p className="text-xs text-[#526071] mt-0.5">
                            Patient: {rx.patientName} · Dr. {rx.doctorName} · {rx.userEmail}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => openRxPreview(rx.id)} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg cursor-pointer">
                            <Eye className="w-3.5 h-3.5" /> View
                          </button>
                          <button type="button" onClick={() => reviewPrescription(rx.id, 'under_review')} className="px-3 py-1.5 text-xs bg-[#EAF3FA] text-[#0B5FA5] rounded-lg cursor-pointer">
                            Under Review
                          </button>
                          <button type="button" onClick={() => reviewPrescription(rx.id, 'approved')} className="px-3 py-1.5 text-xs bg-[#1E8E68] text-white rounded-lg cursor-pointer">
                            Approve
                          </button>
                          <button type="button" onClick={() => setRejectDraft({ id: rx.id, reason: '' })} className="px-3 py-1.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded-lg cursor-pointer">
                            Reject
                          </button>
                        </div>
                      </div>
                      {rejectDraft?.id === rx.id && (
                        <div className="flex gap-2">
                          <input
                            value={rejectDraft.reason}
                            onChange={(e) => setRejectDraft({ id: rx.id, reason: e.target.value })}
                            placeholder="Required rejection reason for customer"
                            className="flex-1 px-3 py-2 border border-red-200 rounded-lg text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => reviewPrescription(rx.id, 'rejected', rejectDraft.reason)}
                            className="px-4 py-2 bg-red-600 text-white text-xs font-medium rounded-lg cursor-pointer"
                          >
                            Confirm Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {previewRx && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                  <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold truncate">{previewRx.name}</h4>
                      <button type="button" onClick={() => setPreviewRx(null)} className="text-xs font-medium text-[#0B5FA5] cursor-pointer">Close</button>
                    </div>
                    {previewRx.mime === 'application/pdf' ? (
                      <iframe src={previewRx.url} title={previewRx.name} className="w-full h-96 rounded-xl border border-slate-200" />
                    ) : (
                      <img src={previewRx.url} alt={previewRx.name} className="max-h-96 mx-auto rounded-xl object-contain" />
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : tab === 'orders' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 overflow-x-auto space-y-4">
              <h2 className="text-lg font-semibold text-[#0F172A]">Order Management</h2>
              {allOrders.length === 0 ? (
                <p className="text-sm text-[#526071] py-8 text-center">No customer orders yet.</p>
              ) : (
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-[#526071]">
                      <th className="py-2 pr-4 font-medium">Order</th>
                      <th className="py-2 pr-4 font-medium">Customer</th>
                      <th className="py-2 pr-4 font-medium">Payment</th>
                      <th className="py-2 pr-4 font-medium text-right">Total</th>
                      <th className="py-2 font-medium">Update Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {allOrders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="py-3 pr-4 font-mono text-xs">{ord.orderNumber}</td>
                        <td className="py-3 pr-4 text-xs text-[#526071]">{ord.customerEmail}</td>
                        <td className="py-3 pr-4 text-xs capitalize">{ord.paymentMethod} · {ord.paymentStatus}</td>
                        <td className="py-3 pr-4 text-right font-semibold">₹{ord.totalInr.toFixed(2)}</td>
                        <td className="py-3">
                          <select
                            value={ord.status}
                            onChange={(e) => updateOrderStatus(ord.id, e.target.value)}
                            className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                          >
                            <option value="pending">Pending</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="packed">Packed</option>
                            <option value="shipped">Shipped</option>
                            <option value="out_for_delivery">Out for Delivery</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : tab === 'customers' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 overflow-x-auto space-y-4">
              <h2 className="text-lg font-semibold text-[#0F172A]">Customers Directory</h2>
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-[#526071]">
                    <th className="py-2 pr-4 font-medium">Name</th>
                    <th className="py-2 pr-4 font-medium">Email</th>
                    <th className="py-2 pr-4 font-medium">Role</th>
                    <th className="py-2 pr-4 font-medium text-right">Orders</th>
                    <th className="py-2 font-medium text-right">Total Spent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 pr-4 font-medium">{c.fullName}</td>
                      <td className="py-3 pr-4 text-xs text-[#526071]">{c.email}</td>
                      <td className="py-3 pr-4 text-xs capitalize">{c.role}</td>
                      <td className="py-3 pr-4 text-right">{c.orderCount}</td>
                      <td className="py-3 text-right font-semibold">₹{c.totalSpentInr.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : tab === 'reports' && overview ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-semibold text-[#0F172A]">Expiry Alerts (≤ 120 Days)</h2>
                {overview.expiryAlerts.length === 0 ? (
                  <p className="text-sm text-[#526071]">All active batches have more than 120 days remaining.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {overview.expiryAlerts.map((a) => (
                      <div key={a.id} className="py-3 flex justify-between gap-2 tabular-nums">
                        <div>
                          <p className="font-semibold text-[#0F172A]">{a.name}</p>
                          <p className="text-[#526071] font-mono">Batch {a.batchNumber} · {a.stockQuantity} units</p>
                        </div>
                        <span className="text-amber-700 font-semibold whitespace-nowrap">{a.daysLeft}d left</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-semibold text-[#0F172A]">Low Stock Items</h2>
                {overview.lowStockItems.length === 0 ? (
                  <p className="text-sm text-[#526071]">All medicines are above their reorder thresholds.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {overview.lowStockItems.map((l) => (
                      <div key={l.id} className="py-3 flex justify-between gap-2 tabular-nums">
                        <div>
                          <p className="font-semibold text-[#0F172A]">{l.name}</p>
                          <p className="text-[#526071] font-mono">{l.sku}</p>
                        </div>
                        <span className="text-red-700 font-semibold whitespace-nowrap">
                          {l.stockQuantity} / {l.reorderThreshold} min
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 overflow-x-auto space-y-4">
              <h2 className="text-lg font-semibold text-[#0F172A]">Pharmacist &amp; Admin Audit Logs</h2>
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-[#526071]">
                    <th className="py-2 pr-4 font-medium">Time</th>
                    <th className="py-2 pr-4 font-medium">Actor</th>
                    <th className="py-2 pr-4 font-medium">Action</th>
                    <th className="py-2 font-medium">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 text-[#526071] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 pr-4">{log.actorEmail} ({log.actorRole})</td>
                      <td className="py-2.5 pr-4 font-mono">{log.action}</td>
                      <td className="py-2.5 text-[#526071]">{log.entityType} {log.entityId ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

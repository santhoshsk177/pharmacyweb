export type UserRole = 'customer' | 'pharmacist' | 'admin';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  avatarUrl: string | null;
  preferredLanguage: 'en' | 'ta';
  isActive: boolean;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  displayOrder: number;
}

export interface Medicine {
  id: number;
  sku: string;
  name: string;
  brandName: string;
  genericName: string;
  categoryId: number;
  categoryName: string;
  description: string;
  usageGuidance: string;
  warnings: string;
  manufacturer: string;
  dosageForm: string;
  packSize: string;
  imageUrl: string | null;
  priceInr: number;
  discountPercent: number;
  finalPriceInr: number;
  stockQuantity: number;
  reorderThreshold: number;
  prescriptionRequired: boolean;
  isFeatured: boolean;
  isBestSeller: boolean;
  isSampleData: boolean;
  isActive: boolean;
  expiryDate?: string;
  batchNumber?: string;
}

export interface CartItem {
  id: number;
  medicineId: number;
  quantity: number;
  medicine: Medicine;
}

export interface Address {
  id: number;
  label: string;
  recipientName: string;
  phone: string;
  streetLine1: string;
  streetLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  isDefault: boolean;
}

export interface Prescription {
  id: number;
  userId?: number;
  userEmail?: string;
  referenceCode: string;
  patientName: string;
  doctorName: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileDataUrl?: string;
  notes: string | null;
  status: 'pending' | 'under_review' | 'approved' | 'rejected';
  reviewerNotes: string | null;
  rejectionReason: string | null;
  reviewedAt: string | null;
  validUntil: string | null;
  createdAt: string;
}

export interface OrderItem {
  id: number;
  medicineId: number;
  medicineNameSnapshot: string;
  unitPriceInr: number;
  discountPercent: number;
  quantity: number;
  lineTotalInr: number;
  prescriptionRequired: boolean;
}

export interface Order {
  id: number;
  orderNumber: string;
  userId?: number;
  customerEmail?: string;
  customerName?: string;
  status: 'pending' | 'confirmed' | 'packed' | 'shipped' | 'out_for_delivery' | 'delivered' | 'cancelled';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded';
  paymentMethod: 'upi' | 'card' | 'cod';
  subtotalInr: number;
  discountInr: number;
  deliveryFeeInr: number;
  totalInr: number;
  couponCode: string | null;
  trackingNumber: string | null;
  estimatedDelivery: string | null;
  prescriptionId: number | null;
  shippingSnapshot: Record<string, string>;
  createdAt: string;
  items?: OrderItem[];
}

export interface PaymentRecord {
  id: number;
  orderId: number;
  orderNumber: string;
  provider: string;
  providerPaymentId: string | null;
  method: string;
  amountInr: number;
  currency: string;
  status: string;
  isTestMode: boolean;
  createdAt: string;
}

export interface Review {
  id: number;
  medicineId: number | null;
  reviewerName: string;
  reviewerCity: string;
  rating: number;
  title: string;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface Coupon {
  id: number;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderInr: number;
  maxDiscountInr: number | null;
  validUntil: string;
}

export interface OdaMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  flaggedEmergency?: boolean;
  medicines?: Array<{
    id: number;
    name: string;
    brandName: string;
    genericName: string;
    categoryName: string;
    priceInr: number;
    discountPercent: number;
    finalPriceInr: number;
    stockQuantity: number;
    inStock: boolean;
    prescriptionRequired: boolean;
    imageUrl: string | null;
  }>;
  createdAt: string;
}

export interface OdaConversationSummary {
  id: number;
  sessionKey: string;
  title: string;
  language: string;
  updatedAt: string;
}

export interface AdminOverview {
  metrics: {
    totalSalesInr: number;
    totalOrders: number;
    totalCustomers: number;
    totalMedicines: number;
    lowStockCount: number;
    pendingPrescriptionsCount: number;
    expiringSoonCount: number;
  };
  recentOrders: Order[];
  salesSeries: Array<{ label: string; revenue: number; orders: number }>;
  bestSellers: Array<{ name: string; sold: number; revenue: number }>;
  expiryAlerts: Array<{
    id: number;
    name: string;
    batchNumber: string;
    expiryDate: string;
    stockQuantity: number;
    daysLeft: number;
  }>;
  lowStockItems: Array<{
    id: number;
    name: string;
    sku: string;
    stockQuantity: number;
    reorderThreshold: number;
  }>;
}

export interface AuditLogRow {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

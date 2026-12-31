import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull().default('Customer'),
    phone: text('phone'),
    role: text('role').notNull().default('customer'), // customer | pharmacist | admin
    avatarUrl: text('avatar_url'),
    preferredLanguage: text('preferred_language').notNull().default('en'), // en | ta
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_users_role').on(t.role), index('idx_users_email').on(t.email)],
);

// 2. admins
export const admins = pgTable(
  'admins',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    department: text('department').notNull().default('Operations'),
    accessLevel: text('access_level').notNull().default('super_admin'), // super_admin | manager
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_admins_user_id').on(t.userId)],
);

// 3. pharmacists
export const pharmacists = pgTable(
  'pharmacists',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    licenseNumber: text('license_number').notNull().unique(),
    stateCouncil: text('state_council').notNull().default('Tamil Nadu Pharmacy Council'),
    qualification: text('qualification').notNull().default('B.Pharm'),
    isVerified: boolean('is_verified').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_pharmacists_license').on(t.licenseNumber)],
);

// 4. categories
export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull().unique(),
    slug: text('slug').notNull().unique(),
    description: text('description'),
    imageUrl: text('image_url'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_categories_slug').on(t.slug)],
);

// 5. medicines
export const medicines = pgTable(
  'medicines',
  {
    id: serial('id').primaryKey(),
    sku: text('sku').notNull().unique(),
    name: text('name').notNull(),
    brandName: text('brand_name').notNull(),
    genericName: text('generic_name').notNull(),
    categoryId: integer('category_id')
      .references(() => categories.id, { onDelete: 'restrict' })
      .notNull(),
    description: text('description').notNull(),
    usageGuidance: text('usage_guidance').notNull(),
    warnings: text('warnings').notNull(),
    manufacturer: text('manufacturer').notNull(),
    dosageForm: text('dosage_form').notNull().default('Tablet'),
    packSize: text('pack_size').notNull().default('10 units'),
    imageUrl: text('image_url'),
    priceInr: numeric('price_inr', { precision: 10, scale: 2 }).notNull(),
    discountPercent: integer('discount_percent').notNull().default(0),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    reorderThreshold: integer('reorder_threshold').notNull().default(15),
    prescriptionRequired: boolean('prescription_required').notNull().default(false),
    isFeatured: boolean('is_featured').notNull().default(false),
    isBestSeller: boolean('is_best_seller').notNull().default(false),
    isSampleData: boolean('is_sample_data').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    expiryDate: text('expiry_date').notNull(), // YYYY-MM-DD (exposed only to admin/pharmacist APIs)
    batchNumber: text('batch_number').notNull(), // exposed only to admin/pharmacist APIs
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_medicines_category').on(t.categoryId),
    index('idx_medicines_name').on(t.name),
    index('idx_medicines_brand').on(t.brandName),
    index('idx_medicines_rx').on(t.prescriptionRequired),
    index('idx_medicines_active').on(t.isActive),
  ],
);

// 6. inventory
export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    medicineId: integer('medicine_id')
      .references(() => medicines.id, { onDelete: 'cascade' })
      .notNull(),
    batchNumber: text('batch_number').notNull(),
    quantityAvailable: integer('quantity_available').notNull().default(0),
    quantityReserved: integer('quantity_reserved').notNull().default(0),
    unitCostInr: numeric('unit_cost_inr', { precision: 10, scale: 2 }).notNull().default('0'),
    expiryDate: text('expiry_date').notNull(), // YYYY-MM-DD
    warehouseLocation: text('warehouse_location').notNull().default('Chennai Hub A1'),
    lastRestockedAt: timestamp('last_restocked_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_inventory_medicine').on(t.medicineId),
    index('idx_inventory_expiry').on(t.expiryDate),
    uniqueIndex('uq_inventory_medicine_batch').on(t.medicineId, t.batchNumber),
  ],
);

// 7. addresses
export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull().default('Home'),
    recipientName: text('recipient_name').notNull(),
    phone: text('phone').notNull(),
    streetLine1: text('street_line_1').notNull(),
    streetLine2: text('street_line_2'),
    city: text('city').notNull(),
    state: text('state').notNull().default('Tamil Nadu'),
    postalCode: text('postal_code').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_addresses_user_id').on(t.userId)],
);

// 8. prescriptions
export const prescriptions = pgTable(
  'prescriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    referenceCode: text('reference_code').notNull().unique(),
    patientName: text('patient_name').notNull(),
    doctorName: text('doctor_name').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(), // image/jpeg | image/png | application/pdf
    fileSizeBytes: integer('file_size_bytes').notNull(),
    fileDataUrl: text('file_data_url').notNull(), // private base64 data URI served only to owner/staff
    notes: text('notes'),
    status: text('status').notNull().default('pending'), // pending | under_review | approved | rejected
    reviewedByPharmacistId: integer('reviewed_by_pharmacist_id').references(() => pharmacists.id, {
      onDelete: 'set null',
    }),
    reviewerNotes: text('reviewer_notes'),
    rejectionReason: text('rejection_reason'),
    reviewedAt: timestamp('reviewed_at'),
    validUntil: text('valid_until'), // YYYY-MM-DD
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_prescriptions_user_id').on(t.userId),
    index('idx_prescriptions_status').on(t.status),
  ],
);

// 9. coupons
export const coupons = pgTable(
  'coupons',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    description: text('description').notNull(),
    discountType: text('discount_type').notNull().default('percent'), // percent | fixed
    discountValue: numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
    minOrderInr: numeric('min_order_inr', { precision: 10, scale: 2 }).notNull().default('0'),
    maxDiscountInr: numeric('max_discount_inr', { precision: 10, scale: 2 }),
    usageLimit: integer('usage_limit').notNull().default(500),
    usedCount: integer('used_count').notNull().default(0),
    validFrom: text('valid_from').notNull(),
    validUntil: text('valid_until').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_coupons_code').on(t.code)],
);

// 10. orders
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    addressId: integer('address_id').references(() => addresses.id, { onDelete: 'set null' }),
    shippingSnapshot: jsonb('shipping_snapshot').notNull(),
    prescriptionId: integer('prescription_id').references(() => prescriptions.id, {
      onDelete: 'set null',
    }),
    couponId: integer('coupon_id').references(() => coupons.id, { onDelete: 'set null' }),
    couponCode: text('coupon_code'),
    status: text('status').notNull().default('confirmed'), // pending | confirmed | packed | shipped | out_for_delivery | delivered | cancelled
    paymentStatus: text('payment_status').notNull().default('pending'), // pending | paid | failed | refunded
    paymentMethod: text('payment_method').notNull().default('upi'), // upi | card | cod
    subtotalInr: numeric('subtotal_inr', { precision: 10, scale: 2 }).notNull(),
    discountInr: numeric('discount_inr', { precision: 10, scale: 2 }).notNull().default('0'),
    deliveryFeeInr: numeric('delivery_fee_inr', { precision: 10, scale: 2 }).notNull().default('0'),
    totalInr: numeric('total_inr', { precision: 10, scale: 2 }).notNull(),
    trackingNumber: text('tracking_number'),
    estimatedDelivery: text('estimated_delivery'),
    customerNote: text('customer_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_orders_user_id').on(t.userId),
    index('idx_orders_status').on(t.status),
    index('idx_orders_created_at').on(t.createdAt),
    index('idx_orders_number').on(t.orderNumber),
  ],
);

// 11. order_items
export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    medicineId: integer('medicine_id')
      .references(() => medicines.id, { onDelete: 'restrict' })
      .notNull(),
    medicineNameSnapshot: text('medicine_name_snapshot').notNull(),
    unitPriceInr: numeric('unit_price_inr', { precision: 10, scale: 2 }).notNull(),
    discountPercent: integer('discount_percent').notNull().default(0),
    quantity: integer('quantity').notNull(),
    lineTotalInr: numeric('line_total_inr', { precision: 10, scale: 2 }).notNull(),
    prescriptionRequired: boolean('prescription_required').notNull().default(false),
  },
  (t) => [index('idx_order_items_order_id').on(t.orderId)],
);

// 12. payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    provider: text('provider').notNull().default('razorpay_test'), // razorpay_test | cod
    providerOrderId: text('provider_order_id'),
    providerPaymentId: text('provider_payment_id'),
    providerSignature: text('provider_signature'),
    method: text('method').notNull().default('upi'), // upi | card | cod
    amountInr: numeric('amount_inr', { precision: 10, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('initiated'), // initiated | captured | failed | refunded
    isTestMode: boolean('is_test_mode').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_payments_order_id').on(t.orderId),
    index('idx_payments_user_id').on(t.userId),
    index('idx_payments_status').on(t.status),
  ],
);

// 13. cart
export const cart = pgTable(
  'cart',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    medicineId: integer('medicine_id')
      .references(() => medicines.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_cart_user_medicine').on(t.userId, t.medicineId),
    index('idx_cart_user_id').on(t.userId),
  ],
);

// 14. wishlist
export const wishlist = pgTable(
  'wishlist',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    medicineId: integer('medicine_id')
      .references(() => medicines.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_wishlist_user_medicine').on(t.userId, t.medicineId),
    index('idx_wishlist_user_id').on(t.userId),
  ],
);

// 15. reviews
export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    medicineId: integer('medicine_id').references(() => medicines.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    reviewerName: text('reviewer_name').notNull(),
    reviewerCity: text('reviewer_city').notNull().default('Chennai'),
    rating: integer('rating').notNull(),
    title: text('title').notNull(),
    comment: text('comment').notNull(),
    isVerifiedPurchase: boolean('is_verified_purchase').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_reviews_medicine_id').on(t.medicineId),
    index('idx_reviews_rating').on(t.rating),
  ],
);

// 16. chatbot_conversations
export const chatbotConversations = pgTable(
  'chatbot_conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key').notNull().unique(),
    title: text('title').notNull().default('ODA Consultation'),
    language: text('language').notNull().default('en'), // en | ta
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_chatbot_conv_user_id').on(t.userId),
    index('idx_chatbot_conv_session').on(t.sessionKey),
  ],
);

// 17. chatbot_messages
export const chatbotMessages = pgTable(
  'chatbot_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => chatbotConversations.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // user | assistant | system
    content: text('content').notNull(),
    language: text('language').notNull().default('en'),
    metadata: jsonb('metadata'), // verified medicine cards or safety flag
    flaggedEmergency: boolean('flagged_emergency').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_chatbot_msg_conv_id').on(t.conversationId),
    index('idx_chatbot_msg_created_at').on(t.createdAt),
  ],
);

// 18. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    details: jsonb('details'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_audit_logs_actor').on(t.actorUserId),
    index('idx_audit_logs_entity').on(t.entityType, t.entityId),
    index('idx_audit_logs_created_at').on(t.createdAt),
  ],
);

// Drizzle Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  adminProfile: one(admins, { fields: [users.id], references: [admins.userId] }),
  pharmacistProfile: one(pharmacists, { fields: [users.id], references: [pharmacists.userId] }),
  addresses: many(addresses),
  prescriptions: many(prescriptions),
  orders: many(orders),
  payments: many(payments),
  cartItems: many(cart),
  wishlistItems: many(wishlist),
  reviews: many(reviews),
  conversations: many(chatbotConversations),
  auditLogs: many(auditLogs),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  medicines: many(medicines),
}));

export const medicinesRelations = relations(medicines, ({ one, many }) => ({
  category: one(categories, { fields: [medicines.categoryId], references: [categories.id] }),
  inventoryBatches: many(inventory),
  reviews: many(reviews),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(users, { fields: [orders.userId], references: [users.id] }),
  prescription: one(prescriptions, { fields: [orders.prescriptionId], references: [prescriptions.id] }),
  coupon: one(coupons, { fields: [orders.couponId], references: [coupons.id] }),
  items: many(orderItems),
  payments: many(payments),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  medicine: one(medicines, { fields: [orderItems.medicineId], references: [medicines.id] }),
}));

export const chatbotConversationsRelations = relations(chatbotConversations, ({ one, many }) => ({
  user: one(users, { fields: [chatbotConversations.userId], references: [users.id] }),
  messages: many(chatbotMessages),
}));

export const chatbotMessagesRelations = relations(chatbotMessages, ({ one }) => ({
  conversation: one(chatbotConversations, {
    fields: [chatbotMessages.conversationId],
    references: [chatbotConversations.id],
  }),
}));

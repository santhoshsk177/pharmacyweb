import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { and, asc, desc, eq, ilike, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  addresses,
  auditLogs,
  cart,
  categories,
  chatbotConversations,
  chatbotMessages,
  coupons,
  inventory,
  medicines,
  orderItems,
  orders,
  payments,
  pharmacists,
  prescriptions,
  reviews,
  users,
  wishlist,
} from './src/db/schema.ts';
import { ensureSeeded } from './src/db/seed.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAdminOrPharmacist,
  requireAuth,
  writeAuditLog,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { runOdaChat } from './src/lib/oda-ai.ts';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));

// API Rate Limiters
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down briefly.' },
});
const odaLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'ODA chat rate limit reached. Please wait a moment before sending another message.' },
});
app.use('/api', apiLimiter);

// Helpers
function formatMedicinePublic(row: {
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
  priceInr: string;
  discountPercent: number;
  stockQuantity: number;
  reorderThreshold: number;
  prescriptionRequired: boolean;
  isFeatured: boolean;
  isBestSeller: boolean;
  isSampleData: boolean;
  isActive: boolean;
  expiryDate?: string;
  batchNumber?: string;
}, includeAdminFields = false) {
  const mrp = Number(row.priceInr);
  const disc = Number(row.discountPercent);
  const finalPriceInr = Number((mrp * (1 - disc / 100)).toFixed(2));
  const base = {
    id: row.id,
    sku: row.sku,
    name: row.name,
    brandName: row.brandName,
    genericName: row.genericName,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    description: row.description,
    usageGuidance: row.usageGuidance,
    warnings: row.warnings,
    manufacturer: row.manufacturer,
    dosageForm: row.dosageForm,
    packSize: row.packSize,
    imageUrl: row.imageUrl,
    priceInr: mrp,
    discountPercent: disc,
    finalPriceInr,
    stockQuantity: row.stockQuantity,
    reorderThreshold: row.reorderThreshold,
    prescriptionRequired: row.prescriptionRequired,
    isFeatured: row.isFeatured,
    isBestSeller: row.isBestSeller,
    isSampleData: row.isSampleData,
    isActive: row.isActive,
  };
  if (includeAdminFields) {
    return { ...base, expiryDate: row.expiryDate, batchNumber: row.batchNumber };
  }
  return base;
}

function daysUntilDate(dateStr: string): number {
  const target = new Date(dateStr + 'T00:00:00Z').getTime();
  const now = Date.now();
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

function computeTotals(params: {
  items: Array<{ priceInr: number; discountPercent: number; quantity: number }>;
  coupon?: { discountType: string; discountValue: string; minOrderInr: string; maxDiscountInr: string | null } | null;
}) {
  const subtotal = params.items.reduce((sum, item) => {
    const unitFinal = Number((item.priceInr * (1 - item.discountPercent / 100)).toFixed(2));
    return sum + unitFinal * item.quantity;
  }, 0);
  const subtotalRounded = Number(subtotal.toFixed(2));
  let discount = 0;
  if (params.coupon && subtotalRounded >= Number(params.coupon.minOrderInr)) {
    const val = Number(params.coupon.discountValue);
    if (params.coupon.discountType === 'percent') {
      discount = (subtotalRounded * val) / 100;
    } else {
      discount = val;
    }
    if (params.coupon.maxDiscountInr) {
      discount = Math.min(discount, Number(params.coupon.maxDiscountInr));
    }
  }
  discount = Number(Math.min(discount, subtotalRounded).toFixed(2));
  const afterDiscount = subtotalRounded - discount;
  const deliveryFee = afterDiscount === 0 ? 0 : afterDiscount >= 499 ? 0 : 49;
  const total = Number((afterDiscount + deliveryFee).toFixed(2));
  return { subtotalInr: subtotalRounded, discountInr: discount, deliveryFeeInr: deliveryFee, totalInr: total };
}

function handleRouteError(res: express.Response, err: unknown, fallback: string) {
  console.error(fallback, err);
  const msg = err instanceof Error && !err.message.includes('SQL') ? err.message : fallback;
  res.status(500).json({ error: msg });
}

// ---------- AUTH / PROFILE ROUTES ----------
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.appUser });
});

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(24).optional().nullable(),
  preferredLanguage: z.enum(['en', 'ta']).optional(),
});

app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details.', issues: parsed.error.issues });
    return;
  }
  try {
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.fullName !== undefined) updates.fullName = parsed.data.fullName;
    if (parsed.data.phone !== undefined) updates.phone = parsed.data.phone;
    if (parsed.data.preferredLanguage !== undefined) updates.preferredLanguage = parsed.data.preferredLanguage;

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, req.appUser!.id))
      .returning();
    res.json({ user: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update profile.');
  }
});

// ---------- PUBLIC CATALOG ROUTES ----------
app.get('/api/categories', async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(categories)
      .where(eq(categories.isActive, true))
      .orderBy(asc(categories.displayOrder));
    res.json({ categories: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load categories.');
  }
});

app.get('/api/medicines', async (req, res) => {
  try {
    await ensureSeeded();
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const categorySlug = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const inStockOnly = req.query.inStock === 'true';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'featured';
    const rxOnly = req.query.rx === 'true' ? true : req.query.rx === 'false' ? false : null;

    const conditions = [eq(medicines.isActive, true)];
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(medicines.name, pattern),
          ilike(medicines.brandName, pattern),
          ilike(medicines.genericName, pattern),
          ilike(medicines.manufacturer, pattern),
        )!,
      );
    }
    if (categorySlug && categorySlug !== 'all') {
      conditions.push(eq(categories.slug, categorySlug));
    }
    if (inStockOnly) {
      conditions.push(sql`${medicines.stockQuantity} > 0`);
    }
    if (rxOnly !== null) {
      conditions.push(eq(medicines.prescriptionRequired, rxOnly));
    }

    const orderByClause =
      sort === 'price_asc'
        ? asc(medicines.priceInr)
        : sort === 'price_desc'
          ? desc(medicines.priceInr)
          : sort === 'discount'
            ? desc(medicines.discountPercent)
            : desc(medicines.isFeatured);

    const rows = await db
      .select({
        id: medicines.id,
        sku: medicines.sku,
        name: medicines.name,
        brandName: medicines.brandName,
        genericName: medicines.genericName,
        categoryId: medicines.categoryId,
        categoryName: categories.name,
        description: medicines.description,
        usageGuidance: medicines.usageGuidance,
        warnings: medicines.warnings,
        manufacturer: medicines.manufacturer,
        dosageForm: medicines.dosageForm,
        packSize: medicines.packSize,
        imageUrl: medicines.imageUrl,
        priceInr: medicines.priceInr,
        discountPercent: medicines.discountPercent,
        stockQuantity: medicines.stockQuantity,
        reorderThreshold: medicines.reorderThreshold,
        prescriptionRequired: medicines.prescriptionRequired,
        isFeatured: medicines.isFeatured,
        isBestSeller: medicines.isBestSeller,
        isSampleData: medicines.isSampleData,
        isActive: medicines.isActive,
      })
      .from(medicines)
      .innerJoin(categories, eq(medicines.categoryId, categories.id))
      .where(and(...conditions))
      .orderBy(orderByClause, asc(medicines.id));

    res.json({ medicines: rows.map((r) => formatMedicinePublic(r, false)) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load medicines.');
  }
});

app.get('/api/medicines/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  try {
    await ensureSeeded();
    const rows = await db
      .select({
        id: medicines.id,
        sku: medicines.sku,
        name: medicines.name,
        brandName: medicines.brandName,
        genericName: medicines.genericName,
        categoryId: medicines.categoryId,
        categoryName: categories.name,
        description: medicines.description,
        usageGuidance: medicines.usageGuidance,
        warnings: medicines.warnings,
        manufacturer: medicines.manufacturer,
        dosageForm: medicines.dosageForm,
        packSize: medicines.packSize,
        imageUrl: medicines.imageUrl,
        priceInr: medicines.priceInr,
        discountPercent: medicines.discountPercent,
        stockQuantity: medicines.stockQuantity,
        reorderThreshold: medicines.reorderThreshold,
        prescriptionRequired: medicines.prescriptionRequired,
        isFeatured: medicines.isFeatured,
        isBestSeller: medicines.isBestSeller,
        isSampleData: medicines.isSampleData,
        isActive: medicines.isActive,
      })
      .from(medicines)
      .innerJoin(categories, eq(medicines.categoryId, categories.id))
      .where(and(eq(medicines.id, id), eq(medicines.isActive, true)))
      .limit(1);

    if (!rows[0]) {
      res.status(404).json({ error: 'Medicine not found.' });
      return;
    }

    const medReviews = await db
      .select()
      .from(reviews)
      .where(eq(reviews.medicineId, id))
      .orderBy(desc(reviews.createdAt))
      .limit(10);

    res.json({ medicine: formatMedicinePublic(rows[0], false), reviews: medReviews });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load medicine details.');
  }
});

app.get('/api/coupons', async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db
      .select({
        id: coupons.id,
        code: coupons.code,
        description: coupons.description,
        discountType: coupons.discountType,
        discountValue: coupons.discountValue,
        minOrderInr: coupons.minOrderInr,
        maxDiscountInr: coupons.maxDiscountInr,
        validUntil: coupons.validUntil,
      })
      .from(coupons)
      .where(eq(coupons.isActive, true));
    res.json({
      coupons: rows.map((c) => ({
        ...c,
        discountValue: Number(c.discountValue),
        minOrderInr: Number(c.minOrderInr),
        maxDiscountInr: c.maxDiscountInr ? Number(c.maxDiscountInr) : null,
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load offers.');
  }
});

app.get('/api/reviews', async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db.select().from(reviews).orderBy(desc(reviews.createdAt)).limit(6);
    res.json({ reviews: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load reviews.');
  }
});

// ---------- CART & WISHLIST ----------
async function getUserCartRows(userId: number) {
  const rows = await db
    .select({
      id: cart.id,
      medicineId: cart.medicineId,
      quantity: cart.quantity,
      sku: medicines.sku,
      name: medicines.name,
      brandName: medicines.brandName,
      genericName: medicines.genericName,
      categoryId: medicines.categoryId,
      categoryName: categories.name,
      description: medicines.description,
      usageGuidance: medicines.usageGuidance,
      warnings: medicines.warnings,
      manufacturer: medicines.manufacturer,
      dosageForm: medicines.dosageForm,
      packSize: medicines.packSize,
      imageUrl: medicines.imageUrl,
      priceInr: medicines.priceInr,
      discountPercent: medicines.discountPercent,
      stockQuantity: medicines.stockQuantity,
      reorderThreshold: medicines.reorderThreshold,
      prescriptionRequired: medicines.prescriptionRequired,
      isFeatured: medicines.isFeatured,
      isBestSeller: medicines.isBestSeller,
      isSampleData: medicines.isSampleData,
      isActive: medicines.isActive,
    })
    .from(cart)
    .innerJoin(medicines, eq(cart.medicineId, medicines.id))
    .innerJoin(categories, eq(medicines.categoryId, categories.id))
    .where(eq(cart.userId, userId))
    .orderBy(asc(cart.createdAt));

  return rows.map((r) => ({
    id: r.id,
    medicineId: r.medicineId,
    quantity: r.quantity,
    medicine: formatMedicinePublic(r, false),
  }));
}

app.get('/api/cart', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = await getUserCartRows(req.appUser!.id);
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load cart.');
  }
});

const cartBodySchema = z.object({
  medicineId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(20).default(1),
});

app.post('/api/cart', requireAuth, async (req: AuthRequest, res) => {
  const parsed = cartBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload.' });
    return;
  }
  try {
    const [med] = await db
      .select()
      .from(medicines)
      .where(and(eq(medicines.id, parsed.data.medicineId), eq(medicines.isActive, true)))
      .limit(1);
    if (!med) {
      res.status(404).json({ error: 'Medicine not found.' });
      return;
    }
    if (med.stockQuantity < parsed.data.quantity) {
      res.status(400).json({ error: `Only ${med.stockQuantity} unit(s) currently available.` });
      return;
    }

    const existing = await db
      .select()
      .from(cart)
      .where(and(eq(cart.userId, req.appUser!.id), eq(cart.medicineId, parsed.data.medicineId)))
      .limit(1);

    if (existing[0]) {
      const nextQty = Math.min(existing[0].quantity + parsed.data.quantity, med.stockQuantity, 20);
      await db
        .update(cart)
        .set({ quantity: nextQty, updatedAt: new Date() })
        .where(eq(cart.id, existing[0].id));
    } else {
      await db.insert(cart).values({
        userId: req.appUser!.id,
        medicineId: parsed.data.medicineId,
        quantity: parsed.data.quantity,
      });
    }
    const items = await getUserCartRows(req.appUser!.id);
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err, 'Failed to add item to cart.');
  }
});

app.patch('/api/cart/:medicineId', requireAuth, async (req: AuthRequest, res) => {
  const medicineId = Number(req.params.medicineId);
  const qty = Number(req.body?.quantity);
  if (!Number.isInteger(medicineId) || !Number.isInteger(qty) || qty < 0 || qty > 20) {
    res.status(400).json({ error: 'Invalid quantity.' });
    return;
  }
  try {
    if (qty === 0) {
      await db
        .delete(cart)
        .where(and(eq(cart.userId, req.appUser!.id), eq(cart.medicineId, medicineId)));
    } else {
      const [med] = await db.select().from(medicines).where(eq(medicines.id, medicineId)).limit(1);
      if (!med || med.stockQuantity < qty) {
        res.status(400).json({ error: 'Requested quantity exceeds current stock.' });
        return;
      }
      await db
        .update(cart)
        .set({ quantity: qty, updatedAt: new Date() })
        .where(and(eq(cart.userId, req.appUser!.id), eq(cart.medicineId, medicineId)));
    }
    const items = await getUserCartRows(req.appUser!.id);
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update cart.');
  }
});

app.delete('/api/cart/:medicineId', requireAuth, async (req: AuthRequest, res) => {
  const medicineId = Number(req.params.medicineId);
  if (!Number.isInteger(medicineId)) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  try {
    await db
      .delete(cart)
      .where(and(eq(cart.userId, req.appUser!.id), eq(cart.medicineId, medicineId)));
    const items = await getUserCartRows(req.appUser!.id);
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err, 'Failed to remove item from cart.');
  }
});

app.get('/api/wishlist', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: medicines.id,
        sku: medicines.sku,
        name: medicines.name,
        brandName: medicines.brandName,
        genericName: medicines.genericName,
        categoryId: medicines.categoryId,
        categoryName: categories.name,
        description: medicines.description,
        usageGuidance: medicines.usageGuidance,
        warnings: medicines.warnings,
        manufacturer: medicines.manufacturer,
        dosageForm: medicines.dosageForm,
        packSize: medicines.packSize,
        imageUrl: medicines.imageUrl,
        priceInr: medicines.priceInr,
        discountPercent: medicines.discountPercent,
        stockQuantity: medicines.stockQuantity,
        reorderThreshold: medicines.reorderThreshold,
        prescriptionRequired: medicines.prescriptionRequired,
        isFeatured: medicines.isFeatured,
        isBestSeller: medicines.isBestSeller,
        isSampleData: medicines.isSampleData,
        isActive: medicines.isActive,
      })
      .from(wishlist)
      .innerJoin(medicines, eq(wishlist.medicineId, medicines.id))
      .innerJoin(categories, eq(medicines.categoryId, categories.id))
      .where(eq(wishlist.userId, req.appUser!.id));
    res.json({ items: rows.map((r) => formatMedicinePublic(r, false)) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load wishlist.');
  }
});

app.post('/api/wishlist/toggle', requireAuth, async (req: AuthRequest, res) => {
  const medicineId = Number(req.body?.medicineId);
  if (!Number.isInteger(medicineId) || medicineId <= 0) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  try {
    const existing = await db
      .select()
      .from(wishlist)
      .where(and(eq(wishlist.userId, req.appUser!.id), eq(wishlist.medicineId, medicineId)))
      .limit(1);
    let saved = false;
    if (existing[0]) {
      await db.delete(wishlist).where(eq(wishlist.id, existing[0].id));
      saved = false;
    } else {
      await db.insert(wishlist).values({ userId: req.appUser!.id, medicineId });
      saved = true;
    }
    res.json({ saved, medicineId });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update wishlist.');
  }
});

// ---------- ADDRESSES ----------
const addressSchema = z.object({
  label: z.string().trim().min(1).max(40).default('Home'),
  recipientName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20),
  streetLine1: z.string().trim().min(4).max(200),
  streetLine2: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100).default('Tamil Nadu'),
  postalCode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
  isDefault: z.boolean().optional(),
});

app.get('/api/addresses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, req.appUser!.id))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt));
    res.json({ addresses: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load addresses.');
  }
});

app.post('/api/addresses', requireAuth, async (req: AuthRequest, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid address details.' });
    return;
  }
  try {
    if (parsed.data.isDefault) {
      await db
        .update(addresses)
        .set({ isDefault: false })
        .where(eq(addresses.userId, req.appUser!.id));
    }
    const [created] = await db
      .insert(addresses)
      .values({ ...parsed.data, userId: req.appUser!.id, isDefault: parsed.data.isDefault ?? false })
      .returning();
    res.status(201).json({ address: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save address.');
  }
});

app.delete('/api/addresses/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid address ID.' });
    return;
  }
  try {
    await db
      .delete(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete address.');
  }
});

// ---------- PRESCRIPTIONS ----------
const prescriptionSchema = z.object({
  patientName: z.string().trim().min(2).max(120),
  doctorName: z.string().trim().min(2).max(120),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
  fileSizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
  fileDataUrl: z.string().min(20),
  notes: z.string().trim().max(500).optional(),
});

app.get('/api/prescriptions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: prescriptions.id,
        referenceCode: prescriptions.referenceCode,
        patientName: prescriptions.patientName,
        doctorName: prescriptions.doctorName,
        fileName: prescriptions.fileName,
        mimeType: prescriptions.mimeType,
        fileSizeBytes: prescriptions.fileSizeBytes,
        notes: prescriptions.notes,
        status: prescriptions.status,
        reviewerNotes: prescriptions.reviewerNotes,
        rejectionReason: prescriptions.rejectionReason,
        reviewedAt: prescriptions.reviewedAt,
        validUntil: prescriptions.validUntil,
        createdAt: prescriptions.createdAt,
      })
      .from(prescriptions)
      .where(eq(prescriptions.userId, req.appUser!.id))
      .orderBy(desc(prescriptions.createdAt));
    res.json({ prescriptions: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load prescriptions.');
  }
});

app.get('/api/prescriptions/:id/file', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid prescription ID.' });
    return;
  }
  try {
    const [row] = await db.select().from(prescriptions).where(eq(prescriptions.id, id)).limit(1);
    if (!row) {
      res.status(404).json({ error: 'Prescription not found.' });
      return;
    }
    const isStaff = req.appUser!.role === 'admin' || req.appUser!.role === 'pharmacist';
    if (row.userId !== req.appUser!.id && !isStaff) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.json({
      id: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType,
      fileDataUrl: row.fileDataUrl,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch prescription file.');
  }
});

app.post('/api/prescriptions', requireAuth, async (req: AuthRequest, res) => {
  const parsed = prescriptionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Upload a valid JPG, PNG, or PDF under 5 MB with patient and doctor details.' });
    return;
  }
  const expectedPrefix = `data:${parsed.data.mimeType};base64,`;
  if (!parsed.data.fileDataUrl.startsWith(expectedPrefix)) {
    res.status(400).json({ error: 'Uploaded file encoding does not match its declared MIME type.' });
    return;
  }
  try {
    const refCode = `RX-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [created] = await db
      .insert(prescriptions)
      .values({
        userId: req.appUser!.id,
        referenceCode: refCode,
        patientName: parsed.data.patientName,
        doctorName: parsed.data.doctorName,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        fileSizeBytes: parsed.data.fileSizeBytes,
        fileDataUrl: parsed.data.fileDataUrl,
        notes: parsed.data.notes ?? null,
        status: 'pending',
      })
      .returning({
        id: prescriptions.id,
        referenceCode: prescriptions.referenceCode,
        patientName: prescriptions.patientName,
        doctorName: prescriptions.doctorName,
        fileName: prescriptions.fileName,
        mimeType: prescriptions.mimeType,
        fileSizeBytes: prescriptions.fileSizeBytes,
        notes: prescriptions.notes,
        status: prescriptions.status,
        createdAt: prescriptions.createdAt,
      });

    await writeAuditLog({
      actor: req.appUser!,
      action: 'prescription.uploaded',
      entityType: 'prescription',
      entityId: created.id,
      details: { referenceCode: created.referenceCode },
      ipAddress: req.ip,
    });

    res.status(201).json({ prescription: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to upload prescription.');
  }
});

// ---------- CHECKOUT & ORDERS ----------
app.post('/api/coupons/validate', requireAuth, async (req: AuthRequest, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  if (!code) {
    res.status(400).json({ error: 'Enter a coupon code.' });
    return;
  }
  try {
    const [coupon] = await db
      .select()
      .from(coupons)
      .where(and(eq(coupons.code, code), eq(coupons.isActive, true)))
      .limit(1);
    if (!coupon) {
      res.status(404).json({ error: 'Coupon code not found or expired.' });
      return;
    }
    const cartRows = await getUserCartRows(req.appUser!.id);
    const totals = computeTotals({
      items: cartRows.map((i) => ({
        priceInr: i.medicine.priceInr,
        discountPercent: i.medicine.discountPercent,
        quantity: i.quantity,
      })),
      coupon,
    });
    if (totals.subtotalInr < Number(coupon.minOrderInr)) {
      res.status(400).json({
        error: `Add ₹${(Number(coupon.minOrderInr) - totals.subtotalInr).toFixed(0)} more to apply ${coupon.code}.`,
      });
      return;
    }
    res.json({
      coupon: {
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: Number(coupon.discountValue),
      },
      totals,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to validate coupon.');
  }
});

const checkoutSchema = z.object({
  addressId: z.number().int().positive(),
  paymentMethod: z.enum(['upi', 'card', 'cod']),
  couponCode: z.string().trim().max(40).optional().nullable(),
  prescriptionId: z.number().int().positive().optional().nullable(),
  customerNote: z.string().trim().max(300).optional().nullable(),
});

app.post('/api/orders/checkout', requireAuth, async (req: AuthRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete delivery address and payment method.' });
    return;
  }

  try {
    const cartRows = await getUserCartRows(req.appUser!.id);
    if (cartRows.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }

    // Strict stock check
    for (const item of cartRows) {
      if (item.medicine.stockQuantity < item.quantity) {
        res.status(400).json({
          error: `${item.medicine.name} only has ${item.medicine.stockQuantity} unit(s) in stock.`,
        });
        return;
      }
    }

    // Strict Rx gating on server side
    const needsPrescription = cartRows.some((i) => i.medicine.prescriptionRequired);
    let verifiedPrescriptionId: number | null = null;
    if (needsPrescription) {
      if (!parsed.data.prescriptionId) {
        res.status(400).json({
          error: 'Prescription-only (Rx) medicines in your cart require an approved pharmacist-verified prescription.',
        });
        return;
      }
      const [rx] = await db
        .select()
        .from(prescriptions)
        .where(
          and(
            eq(prescriptions.id, parsed.data.prescriptionId),
            eq(prescriptions.userId, req.appUser!.id),
          ),
        )
        .limit(1);
      if (!rx || rx.status !== 'approved') {
        res.status(400).json({
          error: 'Selected prescription must be approved by a licensed pharmacist before ordering Rx medicines.',
        });
        return;
      }
      verifiedPrescriptionId = rx.id;
    }

    // Address ownership check
    const [addr] = await db
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, parsed.data.addressId), eq(addresses.userId, req.appUser!.id)))
      .limit(1);
    if (!addr) {
      res.status(404).json({ error: 'Selected delivery address was not found.' });
      return;
    }

    // Coupon calculation on server
    let appliedCoupon = null;
    if (parsed.data.couponCode) {
      const code = parsed.data.couponCode.toUpperCase();
      const [c] = await db
        .select()
        .from(coupons)
        .where(and(eq(coupons.code, code), eq(coupons.isActive, true)))
        .limit(1);
      if (c) appliedCoupon = c;
    }

    const totals = computeTotals({
      items: cartRows.map((i) => ({
        priceInr: i.medicine.priceInr,
        discountPercent: i.medicine.discountPercent,
        quantity: i.quantity,
      })),
      coupon: appliedCoupon,
    });

    const isCod = parsed.data.paymentMethod === 'cod';
    const orderNumber = `SC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const trackingNumber = `TRK${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const eta = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [createdOrder] = await db
      .insert(orders)
      .values({
        orderNumber,
        userId: req.appUser!.id,
        addressId: addr.id,
        shippingSnapshot: {
          label: addr.label,
          recipientName: addr.recipientName,
          phone: addr.phone,
          streetLine1: addr.streetLine1,
          streetLine2: addr.streetLine2 ?? '',
          city: addr.city,
          state: addr.state,
          postalCode: addr.postalCode,
        },
        prescriptionId: verifiedPrescriptionId,
        couponId: appliedCoupon?.id ?? null,
        couponCode: appliedCoupon?.code ?? null,
        status: 'confirmed',
        paymentStatus: isCod ? 'pending' : 'paid',
        paymentMethod: parsed.data.paymentMethod,
        subtotalInr: totals.subtotalInr.toFixed(2),
        discountInr: totals.discountInr.toFixed(2),
        deliveryFeeInr: totals.deliveryFeeInr.toFixed(2),
        totalInr: totals.totalInr.toFixed(2),
        trackingNumber,
        estimatedDelivery: eta,
        customerNote: parsed.data.customerNote ?? null,
      })
      .returning();

    for (const item of cartRows) {
      const unitFinal = Number((item.medicine.priceInr * (1 - item.medicine.discountPercent / 100)).toFixed(2));
      await db.insert(orderItems).values({
        orderId: createdOrder.id,
        medicineId: item.medicine.id,
        medicineNameSnapshot: item.medicine.name,
        unitPriceInr: unitFinal.toFixed(2),
        discountPercent: item.medicine.discountPercent,
        quantity: item.quantity,
        lineTotalInr: (unitFinal * item.quantity).toFixed(2),
        prescriptionRequired: item.medicine.prescriptionRequired,
      });

      // Decrement medicine stock safely
      await db
        .update(medicines)
        .set({
          stockQuantity: sql`GREATEST(0, ${medicines.stockQuantity} - ${item.quantity})`,
          updatedAt: new Date(),
        })
        .where(eq(medicines.id, item.medicine.id));
    }

    if (appliedCoupon && totals.discountInr > 0) {
      await db
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(eq(coupons.id, appliedCoupon.id));
    }

    // Create Razorpay Test-Mode payment record
    const providerOrderId = isCod ? null : `order_test_${crypto.randomBytes(6).toString('hex')}`;
    const providerPaymentId = isCod ? null : `pay_test_${crypto.randomBytes(6).toString('hex')}`;
    const secret = process.env.RAZORPAY_KEY_SECRET ?? 'smartcare_test_mode_hmac';
    const providerSignature = isCod
      ? null
      : crypto
          .createHmac('sha256', secret)
          .update(`${providerOrderId}|${providerPaymentId}`)
          .digest('hex');

    await db.insert(payments).values({
      orderId: createdOrder.id,
      userId: req.appUser!.id,
      provider: isCod ? 'cod' : 'razorpay_test',
      providerOrderId,
      providerPaymentId,
      providerSignature,
      method: parsed.data.paymentMethod,
      amountInr: totals.totalInr.toFixed(2),
      currency: 'INR',
      status: isCod ? 'initiated' : 'captured',
      isTestMode: true,
    });

    // Clear user's cart
    await db.delete(cart).where(eq(cart.userId, req.appUser!.id));

    await writeAuditLog({
      actor: req.appUser!,
      action: 'order.placed',
      entityType: 'order',
      entityId: createdOrder.orderNumber,
      details: { totalInr: totals.totalInr, paymentMethod: parsed.data.paymentMethod, prescriptionId: verifiedPrescriptionId },
      ipAddress: req.ip,
    });

    res.status(201).json({
      order: {
        ...createdOrder,
        subtotalInr: Number(createdOrder.subtotalInr),
        discountInr: Number(createdOrder.discountInr),
        deliveryFeeInr: Number(createdOrder.deliveryFeeInr),
        totalInr: Number(createdOrder.totalInr),
      },
      paymentMode: isCod ? 'cod' : 'razorpay_test',
      paymentReference: providerPaymentId,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to place order.');
  }
});

app.get('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, req.appUser!.id))
      .orderBy(desc(orders.createdAt));

    const enriched = await Promise.all(
      rows.map(async (o) => {
        const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
        return {
          ...o,
          subtotalInr: Number(o.subtotalInr),
          discountInr: Number(o.discountInr),
          deliveryFeeInr: Number(o.deliveryFeeInr),
          totalInr: Number(o.totalInr),
          items: items.map((i) => ({
            ...i,
            unitPriceInr: Number(i.unitPriceInr),
            lineTotalInr: Number(i.lineTotalInr),
          })),
        };
      }),
    );

    res.json({ orders: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load orders.');
  }
});

app.get('/api/payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        orderNumber: orders.orderNumber,
        provider: payments.provider,
        providerPaymentId: payments.providerPaymentId,
        method: payments.method,
        amountInr: payments.amountInr,
        currency: payments.currency,
        status: payments.status,
        isTestMode: payments.isTestMode,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .where(eq(payments.userId, req.appUser!.id))
      .orderBy(desc(payments.createdAt));

    res.json({
      payments: rows.map((p) => ({ ...p, amountInr: Number(p.amountInr) })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load payment history.');
  }
});

// ---------- ODA AI CHATBOT ROUTES ----------
const odaChatSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  sessionKey: z.string().trim().min(4).max(128),
  language: z.enum(['en', 'ta']).default('en'),
});

app.post('/api/oda/chat', odaLimiter, optionalAuth, async (req: AuthRequest, res) => {
  const parsed = odaChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid message for ODA.' });
    return;
  }
  try {
    await ensureSeeded();
    const result = await runOdaChat({
      message: parsed.data.message,
      sessionKey: parsed.data.sessionKey,
      language: parsed.data.language,
      appUser: req.appUser,
    });
    res.json(result);
  } catch (err) {
    console.error('ODA chat error:', err);
    const msg = err instanceof Error ? err.message : 'ODA assistant could not respond right now.';
    res.status(502).json({ error: msg });
  }
});

app.get('/api/oda/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convs = await db
      .select({
        id: chatbotConversations.id,
        sessionKey: chatbotConversations.sessionKey,
        title: chatbotConversations.title,
        language: chatbotConversations.language,
        updatedAt: chatbotConversations.updatedAt,
      })
      .from(chatbotConversations)
      .where(eq(chatbotConversations.userId, req.appUser!.id))
      .orderBy(desc(chatbotConversations.updatedAt))
      .limit(20);
    res.json({ conversations: convs });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load conversation history.');
  }
});

app.get('/api/oda/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  try {
    const [conv] = await db
      .select()
      .from(chatbotConversations)
      .where(and(eq(chatbotConversations.id, id), eq(chatbotConversations.userId, req.appUser!.id)))
      .limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const msgs = await db
      .select()
      .from(chatbotMessages)
      .where(eq(chatbotMessages.conversationId, id))
      .orderBy(asc(chatbotMessages.createdAt));
    res.json({
      conversation: conv,
      messages: msgs.map((m) => ({
        id: String(m.id),
        role: m.role,
        content: m.content,
        flaggedEmergency: m.flaggedEmergency,
        medicines: (m.metadata as { medicines?: unknown[] } | null)?.medicines ?? undefined,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load conversation messages.');
  }
});

// ---------- ADMIN & PHARMACIST DASHBOARD ROUTES ----------
app.get('/api/admin/overview', requireAuth, requireAdminOrPharmacist, async (_req, res) => {
  try {
    await ensureSeeded();
    const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt));
    const allUsers = await db.select({ id: users.id }).from(users);
    const allMeds = await db.select().from(medicines).where(eq(medicines.isActive, true));
    const pendingRx = await db
      .select({ id: prescriptions.id })
      .from(prescriptions)
      .where(or(eq(prescriptions.status, 'pending'), eq(prescriptions.status, 'under_review')));

    const totalSalesInr = allOrders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + Number(o.totalInr), 0);

    const lowStockItems = allMeds
      .filter((m) => m.stockQuantity <= m.reorderThreshold)
      .map((m) => ({
        id: m.id,
        name: m.name,
        sku: m.sku,
        stockQuantity: m.stockQuantity,
        reorderThreshold: m.reorderThreshold,
      }));

    const expiryAlerts = allMeds
      .map((m) => ({
        id: m.id,
        name: m.name,
        batchNumber: m.batchNumber,
        expiryDate: m.expiryDate,
        stockQuantity: m.stockQuantity,
        daysLeft: daysUntilDate(m.expiryDate),
      }))
      .filter((a) => a.daysLeft <= 120)
      .sort((a, b) => a.daysLeft - b.daysLeft);

    // Aggregate order items for best sellers
    const allOrderItems = await db.select().from(orderItems);
    const medAgg = new Map<string, { name: string; sold: number; revenue: number }>();
    for (const oi of allOrderItems) {
      const prev = medAgg.get(oi.medicineNameSnapshot) ?? {
        name: oi.medicineNameSnapshot,
        sold: 0,
        revenue: 0,
      };
      prev.sold += oi.quantity;
      prev.revenue += Number(oi.lineTotalInr);
      medAgg.set(oi.medicineNameSnapshot, prev);
    }
    const bestSellers = Array.from(medAgg.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    // Aggregate last 7 days revenue series
    const dayMap = new Map<string, { label: string; revenue: number; orders: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      dayMap.set(key, { label, revenue: 0, orders: 0 });
    }
    for (const o of allOrders) {
      const key = new Date(o.createdAt).toISOString().slice(0, 10);
      const slot = dayMap.get(key);
      if (slot && o.status !== 'cancelled') {
        slot.revenue = Number((slot.revenue + Number(o.totalInr)).toFixed(2));
        slot.orders += 1;
      }
    }

    res.json({
      metrics: {
        totalSalesInr: Number(totalSalesInr.toFixed(2)),
        totalOrders: allOrders.length,
        totalCustomers: allUsers.length,
        totalMedicines: allMeds.length,
        lowStockCount: lowStockItems.length,
        pendingPrescriptionsCount: pendingRx.length,
        expiringSoonCount: expiryAlerts.length,
      },
      recentOrders: allOrders.slice(0, 6).map((o) => ({
        ...o,
        subtotalInr: Number(o.subtotalInr),
        discountInr: Number(o.discountInr),
        deliveryFeeInr: Number(o.deliveryFeeInr),
        totalInr: Number(o.totalInr),
      })),
      salesSeries: Array.from(dayMap.values()),
      bestSellers,
      expiryAlerts,
      lowStockItems,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load admin overview.');
  }
});

app.get('/api/admin/medicines', requireAuth, requireAdminOrPharmacist, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: medicines.id,
        sku: medicines.sku,
        name: medicines.name,
        brandName: medicines.brandName,
        genericName: medicines.genericName,
        categoryId: medicines.categoryId,
        categoryName: categories.name,
        description: medicines.description,
        usageGuidance: medicines.usageGuidance,
        warnings: medicines.warnings,
        manufacturer: medicines.manufacturer,
        dosageForm: medicines.dosageForm,
        packSize: medicines.packSize,
        imageUrl: medicines.imageUrl,
        priceInr: medicines.priceInr,
        discountPercent: medicines.discountPercent,
        stockQuantity: medicines.stockQuantity,
        reorderThreshold: medicines.reorderThreshold,
        prescriptionRequired: medicines.prescriptionRequired,
        isFeatured: medicines.isFeatured,
        isBestSeller: medicines.isBestSeller,
        isSampleData: medicines.isSampleData,
        isActive: medicines.isActive,
        expiryDate: medicines.expiryDate,
        batchNumber: medicines.batchNumber,
      })
      .from(medicines)
      .innerJoin(categories, eq(medicines.categoryId, categories.id))
      .orderBy(desc(medicines.updatedAt));
    res.json({ medicines: rows.map((r) => formatMedicinePublic(r, true)) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load admin medicines.');
  }
});

const adminMedicineSchema = z.object({
  sku: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(160),
  brandName: z.string().trim().min(1).max(120),
  genericName: z.string().trim().min(1).max(160),
  categoryId: z.number().int().positive(),
  description: z.string().trim().min(5).max(1000),
  usageGuidance: z.string().trim().min(3).max(500).default('Use as directed on the label or by a qualified doctor.'),
  warnings: z.string().trim().min(3).max(500).default('Keep out of reach of children.'),
  manufacturer: z.string().trim().min(2).max(120),
  dosageForm: z.string().trim().min(2).max(60).default('Tablet'),
  packSize: z.string().trim().min(2).max(60).default('10 units'),
  imageUrl: z.string().trim().max(300).optional().nullable(),
  priceInr: z.number().min(0).max(100000),
  discountPercent: z.number().int().min(0).max(90).default(0),
  stockQuantity: z.number().int().min(0).max(100000),
  reorderThreshold: z.number().int().min(1).max(1000).default(15),
  prescriptionRequired: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  batchNumber: z.string().trim().min(2).max(60),
});

app.post('/api/admin/medicines', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const parsed = adminMedicineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid medicine payload.' });
    return;
  }
  try {
    const [created] = await db
      .insert(medicines)
      .values({
        ...parsed.data,
        priceInr: parsed.data.priceInr.toFixed(2),
        isSampleData: false,
      })
      .returning();

    await db.insert(inventory).values({
      medicineId: created.id,
      batchNumber: created.batchNumber,
      quantityAvailable: created.stockQuantity,
      unitCostInr: (Number(created.priceInr) * 0.68).toFixed(2),
      expiryDate: created.expiryDate,
    });

    await writeAuditLog({
      actor: req.appUser!,
      action: 'medicine.created',
      entityType: 'medicine',
      entityId: created.id,
      details: { sku: created.sku, name: created.name },
      ipAddress: req.ip,
    });

    res.status(201).json({ medicine: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create medicine.');
  }
});

app.patch('/api/admin/medicines/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  const partialSchema = adminMedicineSchema.partial().extend({ isActive: z.boolean().optional() });
  const parsed = partialSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload.' });
    return;
  }
  try {
    const updates: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() };
    if (parsed.data.priceInr !== undefined) {
      updates.priceInr = parsed.data.priceInr.toFixed(2);
    }
    const [updated] = await db.update(medicines).set(updates).where(eq(medicines.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Medicine not found.' });
      return;
    }
    await writeAuditLog({
      actor: req.appUser!,
      action: 'medicine.updated',
      entityType: 'medicine',
      entityId: id,
      details: parsed.data,
      ipAddress: req.ip,
    });
    res.json({ medicine: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update medicine.');
  }
});

app.delete('/api/admin/medicines/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  try {
    await db
      .update(medicines)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(medicines.id, id));
    await writeAuditLog({
      actor: req.appUser!,
      action: 'medicine.archived',
      entityType: 'medicine',
      entityId: id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to archive medicine.');
  }
});

app.get('/api/admin/orders', requireAuth, requireAdminOrPharmacist, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        userId: orders.userId,
        customerEmail: users.email,
        customerName: users.fullName,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        paymentMethod: orders.paymentMethod,
        subtotalInr: orders.subtotalInr,
        discountInr: orders.discountInr,
        deliveryFeeInr: orders.deliveryFeeInr,
        totalInr: orders.totalInr,
        couponCode: orders.couponCode,
        trackingNumber: orders.trackingNumber,
        estimatedDelivery: orders.estimatedDelivery,
        prescriptionId: orders.prescriptionId,
        shippingSnapshot: orders.shippingSnapshot,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(users, eq(orders.userId, users.id))
      .orderBy(desc(orders.createdAt));

    res.json({
      orders: rows.map((o) => ({
        ...o,
        subtotalInr: Number(o.subtotalInr),
        discountInr: Number(o.discountInr),
        deliveryFeeInr: Number(o.deliveryFeeInr),
        totalInr: Number(o.totalInr),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load orders.');
  }
});

const orderUpdateSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']).optional(),
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded']).optional(),
});

app.patch('/api/admin/orders/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = orderUpdateSchema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid order update.' });
    return;
  }
  try {
    const [updated] = await db
      .update(orders)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(orders.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    await writeAuditLog({
      actor: req.appUser!,
      action: 'order.status_updated',
      entityType: 'order',
      entityId: updated.orderNumber,
      details: parsed.data,
      ipAddress: req.ip,
    });
    res.json({ order: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update order.');
  }
});

app.get('/api/admin/prescriptions', requireAuth, requireAdminOrPharmacist, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: prescriptions.id,
        userId: prescriptions.userId,
        userEmail: users.email,
        referenceCode: prescriptions.referenceCode,
        patientName: prescriptions.patientName,
        doctorName: prescriptions.doctorName,
        fileName: prescriptions.fileName,
        mimeType: prescriptions.mimeType,
        fileSizeBytes: prescriptions.fileSizeBytes,
        notes: prescriptions.notes,
        status: prescriptions.status,
        reviewerNotes: prescriptions.reviewerNotes,
        rejectionReason: prescriptions.rejectionReason,
        reviewedAt: prescriptions.reviewedAt,
        validUntil: prescriptions.validUntil,
        createdAt: prescriptions.createdAt,
      })
      .from(prescriptions)
      .innerJoin(users, eq(prescriptions.userId, users.id))
      .orderBy(desc(prescriptions.createdAt));
    res.json({ prescriptions: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load prescriptions queue.');
  }
});

const rxReviewSchema = z.object({
  status: z.enum(['under_review', 'approved', 'rejected']),
  reviewerNotes: z.string().trim().max(500).optional(),
  rejectionReason: z.string().trim().max(500).optional(),
});

app.patch('/api/admin/prescriptions/:id', requireAuth, requireAdminOrPharmacist, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = rxReviewSchema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid prescription review payload.' });
    return;
  }
  if (parsed.data.status === 'rejected' && !parsed.data.rejectionReason?.trim()) {
    res.status(400).json({ error: 'Provide a rejection reason so the customer knows what to re-upload.' });
    return;
  }
  try {
    const [pharm] = await db
      .select()
      .from(pharmacists)
      .where(eq(pharmacists.userId, req.appUser!.id))
      .limit(1);

    const validUntil =
      parsed.data.status === 'approved'
        ? new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : null;

    const [updated] = await db
      .update(prescriptions)
      .set({
        status: parsed.data.status,
        reviewerNotes: parsed.data.reviewerNotes ?? null,
        rejectionReason: parsed.data.status === 'rejected' ? parsed.data.rejectionReason ?? null : null,
        reviewedByPharmacistId: pharm?.id ?? null,
        reviewedAt: new Date(),
        validUntil,
        updatedAt: new Date(),
      })
      .where(eq(prescriptions.id, id))
      .returning({
        id: prescriptions.id,
        referenceCode: prescriptions.referenceCode,
        status: prescriptions.status,
        reviewerNotes: prescriptions.reviewerNotes,
        rejectionReason: prescriptions.rejectionReason,
        reviewedAt: prescriptions.reviewedAt,
        validUntil: prescriptions.validUntil,
      });

    if (!updated) {
      res.status(404).json({ error: 'Prescription not found.' });
      return;
    }

    await writeAuditLog({
      actor: req.appUser!,
      action: `prescription.${parsed.data.status}`,
      entityType: 'prescription',
      entityId: updated.referenceCode,
      details: {
        status: parsed.data.status,
        rejectionReason: parsed.data.rejectionReason ?? null,
      },
      ipAddress: req.ip,
    });

    res.json({ prescription: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to review prescription.');
  }
});

app.get('/api/admin/customers', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));

    const enriched = await Promise.all(
      rows.map(async (u) => {
        const ordRows = await db
          .select({ totalInr: orders.totalInr })
          .from(orders)
          .where(eq(orders.userId, u.id));
        return {
          ...u,
          orderCount: ordRows.length,
          totalSpentInr: Number(ordRows.reduce((s, o) => s + Number(o.totalInr), 0).toFixed(2)),
        };
      }),
    );

    res.json({ customers: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load customers.');
  }
});

app.get('/api/admin/audit-logs', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
    res.json({ logs: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load audit logs.');
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'smartcare-pharmacy' });
});

// Start Vite dev middleware or static prod build
async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartCare Pharmacy server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

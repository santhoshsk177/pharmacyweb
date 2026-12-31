import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  categories,
  chatbotConversations,
  chatbotMessages,
  medicines,
  orders,
} from '../db/schema.ts';
import type { AppUserRecord } from '../middleware/auth.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const EMERGENCY_PATTERNS = [
  /chest\s*pain/i,
  /heart\s*attack/i,
  /cannot\s*breathe/i,
  /trouble\s*breathing/i,
  /difficulty\s*breathing/i,
  /severe\s*bleeding/i,
  /unconscious/i,
  /stroke/i,
  /seizure/i,
  /overdose/i,
  /suicide/i,
  /self\s*harm/i,
  /anaphylaxis/i,
  /nenju\s*vali/i,
  /moochu\s*thinaral/i,
  /நெஞ்சு\s*வலி/,
  /மூச்சு\s*திணறல்/,
];

export interface OdaMedicineCard {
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
}

export function detectEmergency(text: string): boolean {
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(text));
}

export async function searchVerifiedMedicines(query: string): Promise<OdaMedicineCard[]> {
  const cleaned = query.trim().slice(0, 80);
  if (!cleaned) return [];
  const pattern = `%${cleaned}%`;
  try {
    const rows = await db
      .select({
        id: medicines.id,
        name: medicines.name,
        brandName: medicines.brandName,
        genericName: medicines.genericName,
        categoryName: categories.name,
        priceInr: medicines.priceInr,
        discountPercent: medicines.discountPercent,
        stockQuantity: medicines.stockQuantity,
        prescriptionRequired: medicines.prescriptionRequired,
        imageUrl: medicines.imageUrl,
      })
      .from(medicines)
      .innerJoin(categories, eq(medicines.categoryId, categories.id))
      .where(
        and(
          eq(medicines.isActive, true),
          or(
            ilike(medicines.name, pattern),
            ilike(medicines.brandName, pattern),
            ilike(medicines.genericName, pattern),
            ilike(categories.name, pattern),
            ilike(medicines.description, pattern),
          ),
        ),
      )
      .limit(5);

    return rows.map((r) => {
      const mrp = Number(r.priceInr);
      const disc = Number(r.discountPercent);
      return {
        id: r.id,
        name: r.name,
        brandName: r.brandName,
        genericName: r.genericName,
        categoryName: r.categoryName,
        priceInr: mrp,
        discountPercent: disc,
        finalPriceInr: Number((mrp * (1 - disc / 100)).toFixed(2)),
        stockQuantity: r.stockQuantity,
        inStock: r.stockQuantity > 0,
        prescriptionRequired: r.prescriptionRequired,
        imageUrl: r.imageUrl,
      };
    });
  } catch (error) {
    console.error('ODA medicine search failed:', error);
    return [];
  }
}

async function getUserRecentOrders(userId: number) {
  try {
    return await db
      .select({
        orderNumber: orders.orderNumber,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        totalInr: orders.totalInr,
        trackingNumber: orders.trackingNumber,
        estimatedDelivery: orders.estimatedDelivery,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt))
      .limit(3);
  } catch (error) {
    console.error('ODA order lookup failed:', error);
    return [];
  }
}

function buildSystemInstruction(language: 'en' | 'ta', isAuthenticated: boolean): string {
  return `You are ODA (Online Drug Assistant), the helpful, calm, safety-first AI pharmacy assistant for SmartCare Pharmacy ("Your Health, Our Priority.").

LANGUAGE:
- Respond naturally in the user's language (English, Tamil script, or Tanglish matching the user's phrasing). Active UI preference: ${language === 'ta' ? 'Tamil / English bilingual' : 'English'}.
- Keep responses concise, structured, warm, and easy to scan (short paragraphs or bullet points).

CRITICAL MEDICAL SAFETY GUARDRAILS (NEVER VIOLATE):
1. NEVER diagnose medical conditions or diseases.
2. NEVER prescribe medicines or tell users which specific prescription medicine they must take.
3. NEVER suggest specific dosages or unsafe drug combinations.
4. For symptoms like fever, cough, headache, stomach pain, etc., clearly explain that these symptoms can have many causes, state that you cannot diagnose or prescribe, and encourage consulting a qualified doctor or licensed pharmacist. You may mention verified store product availability only as general catalog information.
5. NEVER fabricate medicine prices, stock levels, expiry dates, or order statuses. Only use exact data returned by the pharmacy database tools.
6. If asked about an order and the user is NOT signed in (${isAuthenticated ? 'CURRENTLY SIGNED IN' : 'NOT SIGNED IN'}), politely ask them to sign in to check live order tracking securely.
7. For urgent symptoms (chest pain, breathing trouble, severe bleeding, overdose, stroke signs), immediately advise contacting emergency medical services (108 / 112 in India) or visiting the nearest hospital.
8. When explaining how to upload a prescription: tell customers they can upload a JPG, PNG, or PDF (max 5 MB) in the Prescriptions section; a licensed pharmacist reviews and approves or rejects it before prescription-only (Rx) medicines can be checked out.`;
}

const ODA_TOOLS = [
  {
    type: 'function' as const,
    name: 'search_medicines',
    description:
      'Search the verified SmartCare Pharmacy PostgreSQL medicine catalog by medicine name, brand, generic name, or category to retrieve exact pricing, stock availability, and prescription status.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search keyword such as paracetamol, cetirizine, vitamin, insulin, moisturizer, etc.',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_my_orders',
    description:
      'Retrieve the authenticated customer recent pharmacy orders and live tracking statuses from the database.',
    parameters: {
      type: 'object',
      properties: {
        order_number: {
          type: 'string',
          description: 'Optional order number filter, e.g. SC-2026-1001',
        },
      },
    },
  },
];

export async function runOdaChat(params: {
  message: string;
  sessionKey: string;
  language: 'en' | 'ta';
  appUser?: AppUserRecord;
}): Promise<{
  reply: string;
  flaggedEmergency: boolean;
  medicines: OdaMedicineCard[];
  conversationId: number | null;
}> {
  const { message, sessionKey, language, appUser } = params;
  const trimmed = message.trim();

  // Persist or load conversation
  let conversationId: number | null = null;
  let history: Array<{ role: string; content: string }> = [];
  let ownershipDenied = false;
  try {
    const existingConv = await db
      .select()
      .from(chatbotConversations)
      .where(eq(chatbotConversations.sessionKey, sessionKey))
      .limit(1);

    if (existingConv[0]) {
      // Protect privacy: never read another authenticated user's conversation
      if (existingConv[0].userId && existingConv[0].userId !== appUser?.id) {
        ownershipDenied = true;
      } else {
        conversationId = existingConv[0].id;
        if (!existingConv[0].userId && appUser) {
          await db
            .update(chatbotConversations)
            .set({ userId: appUser.id, updatedAt: new Date() })
            .where(eq(chatbotConversations.id, conversationId));
        }
        const prevMsgs = await db
          .select({ role: chatbotMessages.role, content: chatbotMessages.content })
          .from(chatbotMessages)
          .where(eq(chatbotMessages.conversationId, conversationId))
          .orderBy(desc(chatbotMessages.createdAt))
          .limit(8);
        history = prevMsgs.reverse();
      }
    } else {
      const inserted = await db
        .insert(chatbotConversations)
        .values({
          sessionKey,
          userId: appUser?.id ?? null,
          title: trimmed.slice(0, 60) || 'ODA Consultation',
          language,
        })
        .returning({ id: chatbotConversations.id });
      conversationId = inserted[0]?.id ?? null;
    }

    if (conversationId) {
      await db.insert(chatbotMessages).values({
        conversationId,
        role: 'user',
        content: trimmed,
        language,
        flaggedEmergency: detectEmergency(trimmed),
      });
    }
  } catch (error) {
    console.error('Failed to persist ODA user message:', error);
  }

  if (ownershipDenied) {
    throw new Error('This chat session belongs to another account.');
  }

  // Immediate emergency triage response (always fast & safe)
  if (detectEmergency(trimmed)) {
    const emergencyReply =
      language === 'ta'
        ? 'அவசர மருத்துவ எச்சரிக்கை: நீங்கள் குறிப்பிட்ட அறிகுறிகள் உடனடி மருத்துவ கவனம் தேவைப்படுபவையாக இருக்கலாம். தயவுசெய்து உடனடியாக 108 / 112 அவசர ஆம்புலன்ஸ் சேவையை அழைக்கவும் அல்லது அருகிலுள்ள மருத்துவமனைக்குச் செல்லவும். ODA ஒரு மருந்தக உதவியாளர் மட்டுமே; அவசர சிகிச்சைக்கு மாற்றல்ல.'
        : 'Urgent Medical Notice: The symptoms you described may require immediate emergency care. Please call emergency medical services (108 or 112 in India, or your local emergency number) or go to the nearest hospital right away. ODA cannot provide emergency triage or diagnosis.';

    if (conversationId) {
      try {
        await db.insert(chatbotMessages).values({
          conversationId,
          role: 'assistant',
          content: emergencyReply,
          language,
          flaggedEmergency: true,
        });
      } catch {
        // ignore log error
      }
    }
    return { reply: emergencyReply, flaggedEmergency: true, medicines: [], conversationId };
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error('ODA AI assistant service is not configured right now.');
  }

  const matchedMedicines: OdaMedicineCard[] = [];
  const systemInstruction = buildSystemInstruction(language, Boolean(appUser));

  const transcriptPrefix = history
    .map((m) => `${m.role === 'user' ? 'Customer' : 'ODA'}: ${m.content}`)
    .join('\n');

  const promptInput = transcriptPrefix
    ? `Recent conversation context:\n${transcriptPrefix}\n\nLatest customer message: ${trimmed}`
    : trimmed;

  const turn1 = await ai.interactions.create({
    model: 'gemini-helium',
    input: promptInput,
    system_instruction: systemInstruction,
    tools: ODA_TOOLS,
    store: false,
  });

  const functionCalls = (turn1.steps ?? []).filter(
    (step): step is Extract<typeof step, { type: 'function_call' }> =>
      step.type === 'function_call',
  );

  let finalReply = turn1.output_text ?? '';

  if (functionCalls.length > 0) {
    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        if (call.name === 'search_medicines') {
          const query = typeof args['query'] === 'string' ? args['query'] : '';
          const found = await searchVerifiedMedicines(query);
          for (const med of found) {
            if (!matchedMedicines.some((m) => m.id === med.id)) {
              matchedMedicines.push(med);
            }
          }
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({
              verified: true,
              currency: 'INR',
              count: found.length,
              medicines: found,
            }),
          };
        }

        if (call.name === 'get_my_orders') {
          if (!appUser) {
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({
                authenticated: false,
                message: 'Customer must sign in to view live order tracking.',
              }),
            };
          }
          const userOrders = await getUserRecentOrders(appUser.id);
          const filterNum =
            typeof args['order_number'] === 'string' ? args['order_number'].trim().toUpperCase() : '';
          const filtered = filterNum
            ? userOrders.filter((o) => o.orderNumber.toUpperCase().includes(filterNum))
            : userOrders;
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({
              authenticated: true,
              orders: filtered.map((o) => ({
                orderNumber: o.orderNumber,
                status: o.status,
                paymentStatus: o.paymentStatus,
                totalInr: Number(o.totalInr),
                trackingNumber: o.trackingNumber,
                estimatedDelivery: o.estimatedDelivery,
              })),
            }),
          };
        }

        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify({ error: 'Unknown tool' }),
        };
      }),
    );

    const turn2 = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        { type: 'user_input', content: [{ type: 'text', text: promptInput }] },
        ...(turn1.steps ?? []),
        ...resultSteps,
      ],
      system_instruction: systemInstruction,
      tools: ODA_TOOLS,
      store: false,
    });

    finalReply = turn2.output_text ?? finalReply;
  }

  if (!finalReply) {
    finalReply =
      language === 'ta'
        ? 'மன்னிக்கவும், இப்போது பதிலை உருவாக்க முடியவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'
        : 'I could not generate a response just now. Please try asking again.';
  }

  if (conversationId) {
    try {
      await db.insert(chatbotMessages).values({
        conversationId,
        role: 'assistant',
        content: finalReply,
        language,
        flaggedEmergency: false,
        metadata: matchedMedicines.length > 0 ? { medicines: matchedMedicines } : null,
      });
      await db
        .update(chatbotConversations)
        .set({ updatedAt: new Date() })
        .where(eq(chatbotConversations.id, conversationId));
    } catch (error) {
      console.error('Failed to persist ODA reply:', error);
    }
  }

  return {
    reply: finalReply,
    flaggedEmergency: false,
    medicines: matchedMedicines,
    conversationId,
  };
}

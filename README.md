# SmartCare Pharmacy – Powered by ODA AI

Tagline: **"Your Health, Our Priority."**

Full-stack AI-powered online pharmacy with verified medicine catalogue, prescription upload & pharmacist review, shopping cart & coupon checkout, Razorpay test-mode payment flow, customer dashboard, admin/pharmacist console, audit logs, and **ODA (Online Drug Assistant)** bilingual chatbot (English & Tamil).

## Live Application Architecture

- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, Framer Motion, Recharts, Lucide React
- **Live Server & API**: Node.js + Express (`server.ts`), Zod input validation, rate limiting, Firebase ID token auth & RBAC
- **Database**: Cloud SQL for **PostgreSQL** with **Drizzle ORM** (`src/db/schema.ts`) covering all 18 relational tables
- **ODA AI Assistant**: Server-side **Gemini API** (`@google/genai` Interactions API) with live PostgreSQL tool calls for verified medicine pricing/stock and authenticated order tracking, Tamil/English bilingual responses, and emergency triage guardrails

## Python FastAPI / SQLAlchemy Reference Backend (`/backend`)

Standalone reference artifacts matching the full Python specification are included under `/backend/`:

- `backend/models.py` — Complete SQLAlchemy 2.0 ORM models for all 18 tables
- `backend/schema.sql` — Pure PostgreSQL DDL schema with PKs, FKs, constraints, and indexes
- `backend/oda_service.py` — FastAPI service for ODA AI chatbot using the OpenAI API
- `backend/requirements.txt` — Python dependency manifest

## Environment Variables

See `.env.example` for placeholders (`GEMINI_API_KEY`, `APP_URL`, optional `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `OPENAI_API_KEY`). Cloud SQL runtime credentials (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) are injected automatically by AI Studio.

## Database Tables (18)

`users`, `admins`, `pharmacists`, `categories`, `medicines`, `inventory`, `addresses`, `prescriptions`, `coupons`, `orders`, `order_items`, `payments`, `cart`, `wishlist`, `reviews`, `chatbot_conversations`, `chatbot_messages`, `audit_logs`.

## Local Development

```bash
npm install
npm run dev
```

For production build:

```bash
npm run build
npm run start
```

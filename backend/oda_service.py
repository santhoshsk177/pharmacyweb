"""
SmartCare Pharmacy – ODA (Online Drug Assistant) FastAPI Service
Uses OpenAI API with strict medical safety guardrails, bilingual Tamil & English support,
verified PostgreSQL medicine & order tool calling via SQLAlchemy, and conversation persistence.
"""
from __future__ import annotations

import json
import os
import re
from typing import Any, Optional

from fastapi import Depends, FastAPI, HTTPException, Header, status
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from models import Category, ChatbotConversation, ChatbotMessage, Medicine, Order, User

app = FastAPI(title="SmartCare Pharmacy – ODA AI Service", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("APP_URL", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

EMERGENCY_REGEX = re.compile(
    r"(chest\s*pain|heart\s*attack|cannot\s*breathe|difficulty\s*breathing|severe\s*bleeding|"
    r"unconscious|stroke|seizure|overdose|anaphylaxis|suicide|self\s*harm|"
    r"nenju\s*vali|moochu\s*thinaral|நெஞ்சு\s*வலி|மூச்சு\s*திணறல்)",
    re.IGNORECASE,
)

ODA_SYSTEM_PROMPT = """
You are ODA (Online Drug Assistant), the safety-first bilingual (English & Tamil) pharmacy assistant
for SmartCare Pharmacy ("Your Health, Our Priority.").

STRICT MEDICAL SAFETY RULES:
1. Never diagnose diseases or medical conditions.
2. Never independently prescribe medicines or tell users which Rx medicine to start.
3. Never suggest unsafe dosages or unverified drug combinations.
4. Explain that symptoms like fever can have different causes and advise consulting a qualified doctor or pharmacist.
5. For medicine availability, price, or prescription requirements, ALWAYS call search_medicines first. Never fabricate prices or stock.
6. For order tracking, ALWAYS call get_customer_orders. If the customer is unauthenticated, ask them to sign in.
7. Direct emergencies immediately to emergency medical services (108 / 112 in India).
8. Respond in the same language the customer uses (English, Tamil, or Tanglish).
"""

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "search_medicines",
            "description": "Search the verified SmartCare Pharmacy PostgreSQL database for medicines, pricing, stock, and Rx requirement.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Medicine, brand, generic name, or category keyword"}
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_customer_orders",
            "description": "Retrieve recent orders and tracking details for the authenticated customer.",
            "parameters": {
                "type": "object",
                "properties": {
                    "order_number": {"type": "string", "description": "Optional order number filter"}
                },
            },
        },
    },
]


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1500)
    session_key: str = Field(..., min_length=4, max_length=128)
    language: str = Field(default="en", pattern="^(en|ta)$")


class ChatResponse(BaseModel):
    reply: str
    flagged_emergency: bool
    medicines: list[dict[str, Any]]
    conversation_id: int


def get_db() -> Session:
    """Provide your configured SQLAlchemy SessionLocal() generator here."""
    raise NotImplementedError("Configure SQLAlchemy engine & SessionLocal using DATABASE_URL env var.")


def get_optional_user(
    authorization: Optional[str] = Header(default=None),
) -> Optional[User]:
    """Verify JWT Bearer token (using PyJWT / Firebase Admin) and return the User row if valid."""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    # Implement JWT verification against SECRET_KEY env var in production deployment
    return None


def search_medicines_db(db: Session, query: str) -> list[dict[str, Any]]:
    pattern = f"%{query.strip()[:80]}%"
    stmt = (
        select(Medicine, Category.name.label("category_name"))
        .join(Category, Medicine.category_id == Category.id)
        .where(
            Medicine.is_active.is_(True),
            or_(
                Medicine.name.ilike(pattern),
                Medicine.brand_name.ilike(pattern),
                Medicine.generic_name.ilike(pattern),
                Category.name.ilike(pattern),
            ),
        )
        .limit(5)
    )
    rows = db.execute(stmt).all()
    results = []
    for med, cat_name in rows:
        mrp = float(med.price_inr)
        final_price = round(mrp * (1 - med.discount_percent / 100), 2)
        results.append(
            {
                "id": med.id,
                "name": med.name,
                "brand_name": med.brand_name,
                "generic_name": med.generic_name,
                "category_name": cat_name,
                "price_inr": mrp,
                "discount_percent": med.discount_percent,
                "final_price_inr": final_price,
                "stock_quantity": med.stock_quantity,
                "in_stock": med.stock_quantity > 0,
                "prescription_required": med.prescription_required,
            }
        )
    return results


@app.post("/api/oda/chat", response_model=ChatResponse)
def oda_chat(
    payload: ChatRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
) -> ChatResponse:
    conv = db.scalar(
        select(ChatbotConversation).where(ChatbotConversation.session_key == payload.session_key)
    )
    if conv is None:
        conv = ChatbotConversation(
            user_id=current_user.id if current_user else None,
            session_key=payload.session_key,
            title=payload.message[:60],
            language=payload.language,
        )
        db.add(conv)
        db.flush()
    elif conv.user_id is not None and (current_user is None or conv.user_id != current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Conversation access denied.")

    is_emergency = bool(EMERGENCY_REGEX.search(payload.message))
    db.add(
        ChatbotMessage(
            conversation_id=conv.id,
            role="user",
            content=payload.message,
            language=payload.language,
            flagged_emergency=is_emergency,
        )
    )

    if is_emergency:
        reply = (
            "அவசர மருத்துவ எச்சரிக்கை: உடனடியாக 108 / 112 அவசர ஆம்புலன்ஸ் சேவையை அழைக்கவும் அல்லது அருகிலுள்ள மருத்துவமனைக்குச் செல்லவும்."
            if payload.language == "ta"
            else "Urgent Medical Notice: Please call emergency medical services (108 or 112 in India) or go to the nearest hospital immediately."
        )
        db.add(
            ChatbotMessage(
                conversation_id=conv.id,
                role="assistant",
                content=reply,
                language=payload.language,
                flagged_emergency=True,
            )
        )
        db.commit()
        return ChatResponse(reply=reply, flagged_emergency=True, medicines=[], conversation_id=conv.id)

    recent_messages = list(
        reversed(
            db.scalars(
                select(ChatbotMessage)
                .where(ChatbotMessage.conversation_id == conv.id)
                .order_by(desc(ChatbotMessage.created_at))
                .limit(10)
            ).all()
        )
    )

    messages: list[dict[str, Any]] = [{"role": "system", "content": ODA_SYSTEM_PROMPT}]
    for msg in recent_messages:
        if msg.role in ("user", "assistant"):
            messages.append({"role": msg.role, "content": msg.content})

    matched_medicines: list[dict[str, Any]] = []
    completion = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=messages,
        tools=TOOLS,
        tool_choice="auto",
        temperature=0.3,
    )
    assistant_msg = completion.choices[0].message

    if assistant_msg.tool_calls:
        messages.append(assistant_msg.model_dump())
        for call in assistant_msg.tool_calls:
            args = json.loads(call.function.arguments or "{}")
            if call.function.name == "search_medicines":
                found = search_medicines_db(db, args.get("query", ""))
                matched_medicines.extend(found)
                tool_output = {"verified": True, "currency": "INR", "medicines": found}
            elif call.function.name == "get_customer_orders":
                if not current_user:
                    tool_output = {"authenticated": False, "message": "Please sign in to track orders."}
                else:
                    orders = db.scalars(
                        select(Order)
                        .where(Order.user_id == current_user.id)
                        .order_by(desc(Order.created_at))
                        .limit(3)
                    ).all()
                    tool_output = {
                        "authenticated": True,
                        "orders": [
                            {
                                "order_number": o.order_number,
                                "status": o.status,
                                "payment_status": o.payment_status,
                                "total_inr": float(o.total_inr),
                                "tracking_number": o.tracking_number,
                            }
                            for o in orders
                        ],
                    }
            else:
                tool_output = {"error": "Unsupported tool"}

            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call.id,
                    "content": json.dumps(tool_output),
                }
            )

        final_completion = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=messages,
            temperature=0.3,
        )
        final_reply = final_completion.choices[0].message.content or ""
    else:
        final_reply = assistant_msg.content or ""

    db.add(
        ChatbotMessage(
            conversation_id=conv.id,
            role="assistant",
            content=final_reply,
            language=payload.language,
            metadata_json={"medicines": matched_medicines} if matched_medicines else None,
            flagged_emergency=False,
        )
    )
    db.commit()
    return ChatResponse(
        reply=final_reply,
        flagged_emergency=False,
        medicines=matched_medicines,
        conversation_id=conv.id,
    )

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  MessageSquare,
  Send,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import type { Medicine, OdaMessage, UserProfile } from '../types';
import { maybeAuthFetch } from '../lib/firebase';
import { MedicineImage } from './MedicineImage';

interface OdaChatbotProps {
  isOpen: boolean;
  onToggle: () => void;
  user: UserProfile | null;
  language: 'en' | 'ta';
  onLanguageChange: (lang: 'en' | 'ta') => void;
  onAddToCart: (medicineId: number) => void;
  onOpenMedicine: (medicineId: number) => void;
  activeSessionKey: string;
  externalMessages?: OdaMessage[] | null;
  onClearExternalMessages?: () => void;
}

const WELCOME_EN =
  'Hello, I am ODA (Online Drug Assistant) at SmartCare Pharmacy. I can check live medicine availability and pricing, explain general usage and safety notes, guide you through prescription uploads, or look up your orders once you sign in. I do not diagnose conditions or prescribe medicines.';

const WELCOME_TA =
  'வணக்கம்! நான் ODA (Online Drug Assistant), SmartCare Pharmacy உதவியாளர். மருந்து கிடைப்புத்தன்மை, விலை, பொதுவான பயன்பாட்டுத் தகவல்கள், மருந்துச் சீட்டு (Prescription) பதிவேற்றம் மற்றும் உங்களது ஆர்டர் நிலையை (Sign in செய்த பிறகு) உடனே சரிபார்க்க உதவுவேன். நான் நோயைக் கண்டறியவோ அல்லது மருந்து பரிந்துரைக்கவோ மாட்டேன்.';

const QUICK_PROMPTS_EN = [
  'Is Paracetamol available?',
  'I have fever, what should I know?',
  'How do I upload a prescription?',
  'Where is my order?',
];

const QUICK_PROMPTS_TA = [
  'Paracetamol available ah?',
  'Enakku fever irukku, enna medicine available?',
  'Prescription eppadi upload seivathu?',
  'En order enga irukku?',
];

export function OdaChatbot({
  isOpen,
  onToggle,
  user,
  language,
  onLanguageChange,
  onAddToCart,
  onOpenMedicine,
  activeSessionKey,
  externalMessages,
  onClearExternalMessages,
}: OdaChatbotProps) {
  const [messages, setMessages] = useState<OdaMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: language === 'ta' ? WELCOME_TA : WELCOME_EN,
      createdAt: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (externalMessages && externalMessages.length > 0) {
      setMessages(externalMessages);
      onClearExternalMessages?.();
    }
  }, [externalMessages, onClearExternalMessages]);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === 'welcome') {
        return [{ ...prev[0], content: language === 'ta' ? WELCOME_TA : WELCOME_EN }];
      }
      return prev;
    });
  }, [language]);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, sending]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setErrorMsg(null);
    const userMessage: OdaMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setSending(true);

    try {
      const res = await maybeAuthFetch('/api/oda/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          sessionKey: activeSessionKey,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? 'ODA could not respond right now.');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          flaggedEmergency: Boolean(data.flaggedEmergency),
          medicines: Array.isArray(data.medicines) ? data.medicines : undefined,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach ODA right now.');
    } finally {
      setSending(false);
    }
  }

  const quickPrompts = language === 'ta' ? QUICK_PROMPTS_TA : QUICK_PROMPTS_EN;

  return (
    <>
      {/* Floating launcher */}
      <div className="fixed bottom-5 right-5 z-40">
        {!isOpen && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Open ODA AI Assistant"
            className="flex items-center gap-2.5 bg-[#0B5FA5] hover:bg-[#084980] text-white px-5 py-3 rounded-full shadow-lg transition-transform hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-4 h-4" />
            <span className="text-sm font-semibold">Ask ODA</span>
          </button>
        )}
      </div>

      {/* Chat Drawer */}
      <AnimatePresence>
        {isOpen && (
          <motion.aside
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[420px] h-[min(620px,calc(100vh-2rem))] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-[#0B5FA5] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <h3 className="text-base font-semibold truncate">ODA Pharmacy Assistant</h3>
                </div>
                <p className="text-xs text-white/80 truncate mt-0.5">
                  Verified catalogue lookup · EN &amp; தமிழ்
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center bg-white/15 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => onLanguageChange('en')}
                    className={`px-2 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                      language === 'en' ? 'bg-white text-[#0B5FA5]' : 'text-white/85 hover:text-white'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => onLanguageChange('ta')}
                    className={`px-2 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                      language === 'ta' ? 'bg-white text-[#0B5FA5]' : 'text-white/85 hover:text-white'
                    }`}
                  >
                    தமிழ்
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onToggle}
                  aria-label="Close ODA"
                  className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#F5F7FA]">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#0B5FA5] text-white rounded-br-sm'
                        : msg.flaggedEmergency
                          ? 'bg-red-50 text-red-900 border border-red-200 rounded-bl-sm'
                          : 'bg-white text-[#0F172A] border border-slate-200/80 rounded-bl-sm'
                    }`}
                  >
                    {msg.flaggedEmergency && (
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-red-700 mb-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Emergency Notice</span>
                      </div>
                    )}
                    {msg.content}
                  </div>

                  {/* Verified DB medicine cards */}
                  {msg.medicines && msg.medicines.length > 0 && (
                    <div className="mt-2.5 w-full max-w-[94%] space-y-2">
                      {msg.medicines.map((med) => (
                        <div
                          key={med.id}
                          className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center gap-3"
                        >
                          <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-slate-100">
                            <MedicineImage src={med.imageUrl} alt={med.name} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenMedicine(med.id)}
                              className="text-xs font-semibold text-[#0F172A] hover:text-[#0B5FA5] text-left truncate block w-full cursor-pointer"
                            >
                              {med.name}
                            </button>
                            <div className="text-[11px] text-[#526071] mt-0.5 tabular-nums">
                              ₹{med.finalPriceInr.toFixed(2)} · {med.inStock ? 'In stock' : 'Out of stock'}
                              {med.prescriptionRequired ? ' · Rx required' : ' · OTC'}
                            </div>
                          </div>
                          {med.inStock && (
                            <button
                              type="button"
                              onClick={() => onAddToCart(med.id)}
                              title="Add to cart"
                              className="p-2 rounded-lg bg-[#EAF3FA] text-[#0B5FA5] hover:bg-[#0B5FA5] hover:text-white transition-colors shrink-0 cursor-pointer"
                            >
                              <ShoppingBag className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-start">
                  <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-4 py-3 text-xs text-[#526071]">
                    {language === 'ta' ? 'ODA சரிபார்க்கிறது...' : 'Checking verified pharmacy data...'}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-3.5 py-2.5 text-xs">
                  {errorMsg}
                </div>
              )}
              <div ref={endRef} />
            </div>

            {/* Quick suggestions */}
            <div className="px-4 py-2.5 bg-white border-t border-slate-100 flex gap-2 overflow-x-auto">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  disabled={sending}
                  className="text-xs px-3 py-1.5 rounded-lg bg-[#F5F7FA] hover:bg-[#EAF3FA] text-[#0F172A] hover:text-[#0B5FA5] whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  language === 'ta'
                    ? 'மருந்து அல்லது ஆர்டர் பற்றி கேளுங்கள்...'
                    : 'Ask about medicines, stock, or orders...'
                }
                className="flex-1 bg-[#F5F7FA] border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0B5FA5]/30 focus:border-[#0B5FA5]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="p-2.5 rounded-xl bg-[#0B5FA5] hover:bg-[#084980] text-white disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            {/* Quiet safety note */}
            <div className="px-4 py-1.5 bg-[#F8FAFC] border-t border-slate-100 text-[11px] text-[#526071] text-center">
              {user
                ? 'Signed in · History saved privately'
                : 'General info only · Not a substitute for a doctor'}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}

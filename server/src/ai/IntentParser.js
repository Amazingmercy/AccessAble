import { OPERATIONS } from "./BankingOperationSchemas.js";

/**
 * Multilingual Banking Intent Parser (English & Nigerian Pidgin)
 * Converts natural speech transcripts into structured banking operations and extracted entities.
 */

const NICKNAME_SYNONYMS = {
  mama: ["mama", "mommy", "mummy", "mum", "mom", "mother", "mami", "iya", "nne"],
  mommy: ["mama", "mommy", "mummy", "mum", "mom", "mother", "mami", "iya", "nne"],
  mummy: ["mama", "mommy", "mummy", "mum", "mom", "mother", "mami", "iya", "nne"],
  papa: ["papa", "daddy", "dad", "father", "pops", "baba", "papi"],
  daddy: ["papa", "daddy", "dad", "father", "pops", "baba", "papi"],
  brother: ["brother", "bro", "brah"],
  bro: ["brother", "bro", "brah"],
  sister: ["sister", "sis"]
};

export function parseSpokenAmount(text) {
  if (!text) return null;
  const words = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
    eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
    seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, million: 1000000
  };

  let s = text.toLowerCase()
    .replace(/,/g, "")
    .replace(/₦|naira|naria|kobo/g, " ")
    .replace(/\b(send|transfer|please|to|give|make|abeg|oya|just|like)\b/g, " ")
    .trim();

  // "50k", "5k", "2.5k"
  const kMatch = s.match(/(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) return Number(kMatch[1]) * 1000;

  // "2m", "1.5m"
  const mMatch = s.match(/(\d+(?:\.\d+)?)\s*m\b/i);
  if (mMatch) return Number(mMatch[1]) * 1000000;

  // Plain digits: "5000"
  const digits = s.match(/\b\d+(?:\.\d+)?\b/);
  if (digits) return Number(digits[0]);

  // Written words: "five thousand"
  let total = 0;
  let current = 0;
  let found = false;

  for (const w of s.split(/\s+/)) {
    if (words[w] !== undefined) {
      found = true;
      const val = words[w];
      if (val === 100) {
        current = (current || 1) * 100;
      } else if (val === 1000) {
        total += (current || 1) * 1000;
        current = 0;
      } else if (val === 1000000) {
        total += (current || 1) * 1000000;
        current = 0;
      } else {
        current += val;
      }
    }
  }

  if (found) return total + current;
  return null;
}

export function extractBeneficiaryQuery(raw) {
  if (!raw) return "";
  let s = raw.toLowerCase()
    .replace(/\b(to send to|send money to|send money give|make you send to|i wan send to|i wan transfer to|wan send to|wan transfer to|transfer money to|transfer to|transfer give|send to|send give|send am give|send am to|send am|pay to|pay|give to|give|for|abeg|please|oya|i want to send to|i want to transfer to)\b/gi, " ")
    .replace(/[,.?!/\\#$%\^&*;:{}=\-_`~()]/g, " ")
    .trim();

  const words = s.split(/\s+/).filter(Boolean);
  if (words.length > 1 && new Set(words).size === 1) {
    return words[0];
  }
  const unique = [...new Set(words)];
  if (unique.length === 1 && unique[0].length >= 3) {
    return unique[0];
  }
  return s;
}

export function matchBeneficiary(rawQuery, beneficiaries = []) {
  if (!beneficiaries.length) return { status: "empty", query: rawQuery };
  const clean = extractBeneficiaryQuery(rawQuery);
  const lower = clean.toLowerCase();

  // 1. Direct match on nickname
  const exact = beneficiaries.filter(b => {
    const nick = (b.nickname || b.name || "").toLowerCase();
    return nick && (lower.includes(nick) || nick.includes(lower));
  });
  if (exact.length === 1) return { status: "matched", beneficiary: exact[0], cleanName: clean };
  if (exact.length > 1) return { status: "ambiguous", matches: exact, cleanName: clean };

  // 2. Synonyms match
  const synMatches = beneficiaries.filter(b => {
    const nick = (b.nickname || b.name || "").toLowerCase();
    for (const [key, synList] of Object.entries(NICKNAME_SYNONYMS)) {
      if (synList.includes(nick) && synList.some(s => lower.includes(s) || s.includes(lower))) {
        return true;
      }
    }
    return false;
  });
  if (synMatches.length === 1) return { status: "matched", beneficiary: synMatches[0], cleanName: clean };
  if (synMatches.length > 1) return { status: "ambiguous", matches: synMatches, cleanName: clean };

  // 3. Match on account holder name
  const holderMatches = beneficiaries.filter(b => {
    const holder = (b.accountHolderName || "").toLowerCase();
    return holder && (lower.includes(holder) || holder.includes(lower));
  });
  if (holderMatches.length === 1) return { status: "matched", beneficiary: holderMatches[0], cleanName: clean };
  if (holderMatches.length > 1) return { status: "ambiguous", matches: holderMatches, cleanName: clean };

  return { status: "none", query: clean || rawQuery };
}

/**
 * Classifies user intent and extracts parameters from English or Nigerian Pidgin.
 * @param {string} text
 * @param {Array} beneficiaries
 * @returns {{ operation: string, confidence: number, parameters: Object, language: string }}
 */
export function parseBankingIntent(text, beneficiaries = []) {
  const t = (text || "").toLowerCase().trim();

  // Cancellation (English & Pidgin)
  if (/\b(cancel|stop|never mind|abort|go back|forget it|leave am|no send am|abeg stop|stop am|forget am|no do am|make you leave am)\b/.test(t)) {
    return {
      operation: OPERATIONS.CANCEL_OPERATION,
      confidence: 0.98,
      parameters: {},
      language: /\b(am|abeg|make you)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Affirmative confirmation (English & Pidgin)
  if (/\b(yes|confirm|proceed|go ahead|do it|send it|sure|ok|okay|oya|oya send am|send am|abeg send am|do am|sharp sharp|na so|yes o|yes now|carry go)\b/.test(t)) {
    return {
      operation: OPERATIONS.CONFIRM_TRANSFER,
      confidence: 0.95,
      parameters: {},
      language: /\b(oya|sharp sharp|na so|carry go|abeg)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Balance Check (English & Pidgin)
  if (/\b(balance|how much|account balance|my money|check balance|how much dey|wetin dey|how much i get|wetin be my balance|how much remain|how much dey inside)\b/.test(t)) {
    return {
      operation: OPERATIONS.CHECK_BALANCE,
      confidence: 0.96,
      parameters: {},
      language: /\b(dey|wetin|i get)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Beneficiaries Enquiry (English, Pidgin & phonetic mishear "play fisheries")
  if (/\b(beneficiar|who can i send|contacts|who are my|saved recipients|play fisheries|play fishery|fisheries|fishery|who dey my list|who i fit send|call my people|people wey i save)\b/.test(t)) {
    return {
      operation: OPERATIONS.LIST_BENEFICIARIES,
      confidence: 0.94,
      parameters: {},
      language: /\b(who dey|i fit|wey i save)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Transfer Initiation (English & Pidgin)
  if (/\b(transfer|send money|send|pay|i wan transfer|i wan send|help me send|make we send|send am|transfer am|pay money)\b/.test(t)) {
    const amount = parseSpokenAmount(t);
    const match = matchBeneficiary(t, beneficiaries);

    return {
      operation: OPERATIONS.INITIATE_TRANSFER,
      confidence: 0.92,
      parameters: {
        amountNaira: amount,
        beneficiary: match.status === "matched" ? match.beneficiary : null,
        ambiguousMatches: match.status === "ambiguous" ? match.matches : null,
        rawBeneficiaryQuery: match.cleanName || match.query || null
      },
      language: /\b(wan|make we|send am|transfer am)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Transaction History
  if (/\b(transaction|recent|history|activity|statement|wetin i spend|how i take spend)\b/.test(t)) {
    return {
      operation: OPERATIONS.TRANSACTION_HISTORY,
      confidence: 0.95,
      parameters: { limit: 3 },
      language: /\b(wetin|how i take)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Help
  if (/\b(help|what can i do|options|commands|features|how e dey work|wetin i fit do)\b/.test(t)) {
    return {
      operation: OPERATIONS.HELP,
      confidence: 0.90,
      parameters: {},
      language: /\b(dey work|wetin i fit)\b/.test(t) ? "pcm" : "en"
    };
  }

  // Unknown / Low Confidence
  return {
    operation: null,
    confidence: 0.3,
    parameters: { rawText: text },
    language: "en"
  };
}

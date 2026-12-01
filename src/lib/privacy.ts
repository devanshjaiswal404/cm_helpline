export type RedactedItemType = 'ID' | 'PHONE' | 'EMAIL' | 'NAME' | 'ADDRESS';

export interface RedactedItem {
  type: RedactedItemType;
  placeholder: string;
  original: string;
}

export interface RedactPIIResult {
  redactedText: string;
  redactedItems: RedactedItem[];
}

const DEVANAGARI_DIGITS_MAP: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

/**
 * 1:1 character-length-preserving normalization of Devanagari digits (०–९ -> 0–9)
 * so match indices on the normalized string map cleanly back to the original text.
 */
function normalizeDevanagariDigits(text: string): string {
  return text.replace(/[०-९]/g, (digit) => DEVANAGARI_DIGITS_MAP[digit] ?? digit);
}

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// 12-digit Aadhaar-style IDs (avoid matching +91... phone numbers)
const ID_12_DIGIT_PATTERN = /(?<![+\d])\d{4}[-\s]?\d{4}[-\s]?\d{4}(?!\d)/g;

// Indian PAN (ABCDE1234F) and Voter EPIC (ABC1234567)
const PAN_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const VOTER_EPIC_PATTERN = /\b[A-Z]{3}\d{7}\b/g;

// Labelled Samagra ID, Ration Card, Consumer No, Account No, Application No, Aadhaar
const LABELLED_ID_PATTERN =
  /(Samagra\s*ID|Samagra|समग्र\s*(?:आईडी|आइडी|क्रमांक|नंबर|नं\.?)?|Ration\s*Card(?:\s*(?:No\.?|Number|ID))?|राशन\s*कार्ड(?:\s*(?:क्रमांक|नंबर|नं\.?))?|Consumer\s*(?:No\.?|Number|ID)|उपभोक्ता\s*(?:क्रमांक|नंबर|नं\.?)|Account\s*(?:No\.?|Number)|A\/C(?:\s*(?:No\.?|Number))?|खाता\s*(?:क्रमांक|नंबर|नं\.?)|Application\s*(?:No\.?|Number|ID)|आवेदन\s*(?:क्रमांक|नंबर|नं\.?)|Aadhaar(?:\s*(?:No\.?|Number|ID))?|आधार(?:\s*(?:क्रमांक|नंबर|नं\.?))?)\s*[:：-]?\s*(?!\[REDACTED_)([A-Za-z0-9][A-Za-z0-9\s-]{3,24}\d(?![A-Za-z0-9-]))/gi;

// 10-digit Indian mobile numbers (starting 6–9) with optional +91 / 91 / 0 and spaces, dots, or hyphens
const INDIAN_PHONE_PATTERN =
  /(?<!\d)(?:\+?91[\s.-]?|0[\s.-]?)?[6-9](?:[\s.-]?\d){9}(?!\d)/g;

// Residential door/house/flat/plot numbers (English & Hindi) and Indian 6-digit PIN codes
const HOUSE_EN_PATTERN =
  /\b(?:House\s*No\.?|H\.?\s*No\.?|Flat\s*(?:No\.?)?|Plot\s*(?:No\.?)?|Door\s*(?:No\.?)?|Quarter\s*(?:No\.?)?|Qtr\.?\s*No\.?)\s*[:.#-]?\s*[A-Za-z0-9]+(?:[/-][A-Za-z0-9]+)?\b/gi;
const HOUSE_HI_PATTERN =
  /(?<![\p{L}\p{N}])(?:मकान\s*(?:नंबर|नं\.?|संख्या)?|म\.?\s*नं\.?|फ्लैट\s*(?:नंबर|नं\.?)?|प्लॉट\s*(?:नंबर|नं\.?)?|क्वार्टर\s*(?:नंबर|नं\.?)?)\s*[:.#-]?\s*[A-Za-z0-9-]+(?:[/-][A-Za-z0-9]+)?(?![\p{L}\p{N}])/giu;
const PIN_LABELLED_PATTERN =
  /(?<![\p{L}\p{N}])(?:PIN\s*Code|Pincode|PIN|पिन\s*कोड|पिनकोड|पिन)\s*[:：-]?\s*[1-8]\d{2}\s?\d{3}(?!\d)/giu;
const PIN_STANDALONE_PATTERN = /(?<![\p{L}\p{N}\d.])[1-8]\d{5}(?![\p{L}\p{N}\d])/gu;

// Explicit English, Hinglish, and Hindi name labels
const NAME_LABEL_PATTERN =
  /(शिकायतकर्ता\s*का\s*नाम|Applicant\s*Name|Complainant\s*Name|Name|Applicant|Complainant|Naam|नाम|प्रार्थी|शिकायतकर्ता|आवेदक)\s*[:：]\s*(?!\[REDACTED_)([^\s\r\n,;|।.[][^\r\n,;|।.[]*?)(?=\s*(?:[,;|।.\r\n[]|$|(?:Phone|Mobile|Email|Address|Mob|Tel|Ward|House|H\.?\s*No|Flat|Plot|PIN|S\/o|D\/o|W\/o|C\/o|मोबाइल|फोन|पता|मकान|वार्ड|पिन|पुत्र|पत्नी|पिता|क्रमांक)\b))/gi;

// Self-introduction name patterns
const MERA_NAAM_HINGLISH_PATTERN =
  /\b(Mera\s+naam)\s+(?!\[REDACTED_)([A-Za-z][A-Za-z.\s]{1,40}?)(?=\s+(?:hai|hain|h)\b|[,\r\n.।])/gi;
const MY_NAME_EN_PATTERN =
  /\b(My\s+name\s+is)\s+(?!\[REDACTED_)([A-Za-z][A-Za-z.\s]{1,40}?)(?=\s*(?:[,;|.\r\n[]|$|\b(?:and|from|residing|living|phone|mob|mobile|email|ward|s\/o|d\/o|w\/o)\b))/gi;
const MERA_NAAM_HI_PATTERN =
  /(?<![\p{L}\p{N}])(मेरा\s+नाम)\s+(?!\[REDACTED_)([^\s\r\n,;|।.[][^\r\n,;|।.[]*?)(?=\s+(?:है|हैं)\b|\s*[,;|।.\r\n[]|$)/giu;

// Kinship / guardian patterns
const KINSHIP_EN_PATTERN =
  /\b(S\/o|D\/o|W\/o|C\/o)\s*[:.]?\s*(?!\[REDACTED_)([^\s\r\n,;|।.[][^\r\n,;|।.[]*?)(?=\s*(?:[,;|।.\r\n[]|$|\b(?:from|of|resident|r\/o|ward|phone|mobile|mob|email|house|h\.?\s*no|flat|plot|pin)\b))/gi;
const KINSHIP_HI_PATTERN =
  /(?<![\p{L}\p{N}])(पुत्र(?:\s*श्री)?|पुत्री(?:\s*श्री)?|पत्नी(?:\s*श्री)?|पिता(?:\s*श्री)?)\s*[:：.]?\s*(?!\[REDACTED_)([^\s\r\n,;|।.[][^\r\n,;|।.[]*?)(?=\s*(?:[,;|।.\r\n[]|$|(?:निवासी|वार्ड|मोबाइल|फोन|पता|मकान|पिन|की|का|के|से|में|हूँ|हूं|है)(?![\p{L}\p{N}])))/giu;

/**
 * Matches `pattern` against a Devanagari-digit-normalized view of `text` and splices
 * replacements back into `text`, preserving surrounding Hindi text intact.
 */
function replaceNormalized(
  text: string,
  pattern: RegExp,
  type: RedactedItemType,
  placeholder: string,
  redactedItems: RedactedItem[],
  buildReplacement?: (originalMatch: string, groups: string[]) => string
): string {
  const normalized = normalizeDevanagariDigits(text);
  const regex = new RegExp(pattern.source, pattern.flags);
  const matches: Array<{
    start: number;
    end: number;
    original: string;
    replacement: string;
  }> = [];

  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const original = text.slice(start, end);
    const groups = match.slice(1).map((g) => g ?? '');
    const replacement = buildReplacement
      ? buildReplacement(original, groups)
      : placeholder;

    matches.push({ start, end, original, replacement });

    if (match[0].length === 0) {
      regex.lastIndex += 1;
    }
  }

  if (matches.length === 0) {
    return text;
  }

  let output = '';
  let cursor = 0;

  for (const item of matches) {
    output += text.slice(cursor, item.start) + item.replacement;
    redactedItems.push({
      type,
      placeholder,
      original: item.original,
    });
    cursor = item.end;
  }

  output += text.slice(cursor);
  return output;
}

/**
 * Redacts PII (emails, Indian government/account IDs, 10-digit Indian mobile numbers
 * including Devanagari numerals, personal/kinship names, and residential door/PIN
 * details) locally while preserving civic landmarks (ward numbers, roads, districts).
 */
export function redactPII(input: string): RedactPIIResult {
  const redactedItems: RedactedItem[] = [];

  // 1. Emails first so embedded digits are never partially matched as IDs/phones
  let redactedText = replaceNormalized(
    input,
    EMAIL_PATTERN,
    'EMAIL',
    '[REDACTED_EMAIL]',
    redactedItems
  );

  // 2. Government & utility account IDs before phones/PINs
  redactedText = replaceNormalized(
    redactedText,
    ID_12_DIGIT_PATTERN,
    'ID',
    '[REDACTED_ID]',
    redactedItems
  );
  redactedText = replaceNormalized(
    redactedText,
    PAN_PATTERN,
    'ID',
    '[REDACTED_ID]',
    redactedItems
  );
  redactedText = replaceNormalized(
    redactedText,
    VOTER_EPIC_PATTERN,
    'ID',
    '[REDACTED_ID]',
    redactedItems
  );
  redactedText = replaceNormalized(
    redactedText,
    LABELLED_ID_PATTERN,
    'ID',
    '[REDACTED_ID]',
    redactedItems,
    (_original, [label]) => `${label.trim()}: [REDACTED_ID]`
  );

  // 3. Indian mobile phone numbers (including Devanagari digits and formatted variants)
  redactedText = replaceNormalized(
    redactedText,
    INDIAN_PHONE_PATTERN,
    'PHONE',
    '[REDACTED_PHONE]',
    redactedItems
  );

  // 4. Residential door/house/flat/plot numbers & 6-digit Indian PIN codes
  //    (Ward numbers, roads, and neighborhoods are deliberately preserved.)
  redactedText = replaceNormalized(
    redactedText,
    HOUSE_EN_PATTERN,
    'ADDRESS',
    '[REDACTED_ADDRESS]',
    redactedItems
  );
  redactedText = replaceNormalized(
    redactedText,
    HOUSE_HI_PATTERN,
    'ADDRESS',
    '[REDACTED_ADDRESS]',
    redactedItems
  );
  redactedText = replaceNormalized(
    redactedText,
    PIN_LABELLED_PATTERN,
    'ADDRESS',
    '[REDACTED_ADDRESS]',
    redactedItems
  );
  redactedText = replaceNormalized(
    redactedText,
    PIN_STANDALONE_PATTERN,
    'ADDRESS',
    '[REDACTED_ADDRESS]',
    redactedItems
  );

  // 5. Personal names & kinship patterns (English, Hinglish, Hindi)
  redactedText = replaceNormalized(
    redactedText,
    NAME_LABEL_PATTERN,
    'NAME',
    '[REDACTED_NAME]',
    redactedItems,
    (_original, [label]) => `${label.trim()}: [REDACTED_NAME]`
  );
  redactedText = replaceNormalized(
    redactedText,
    MERA_NAAM_HINGLISH_PATTERN,
    'NAME',
    '[REDACTED_NAME]',
    redactedItems,
    (_original, [prefix]) => `${prefix} [REDACTED_NAME]`
  );
  redactedText = replaceNormalized(
    redactedText,
    MY_NAME_EN_PATTERN,
    'NAME',
    '[REDACTED_NAME]',
    redactedItems,
    (_original, [prefix]) => `${prefix} [REDACTED_NAME]`
  );
  redactedText = replaceNormalized(
    redactedText,
    MERA_NAAM_HI_PATTERN,
    'NAME',
    '[REDACTED_NAME]',
    redactedItems,
    (_original, [prefix]) => `${prefix} [REDACTED_NAME]`
  );
  redactedText = replaceNormalized(
    redactedText,
    KINSHIP_EN_PATTERN,
    'NAME',
    '[REDACTED_NAME]',
    redactedItems,
    (_original, [relation]) => `${relation} [REDACTED_NAME]`
  );
  redactedText = replaceNormalized(
    redactedText,
    KINSHIP_HI_PATTERN,
    'NAME',
    '[REDACTED_NAME]',
    redactedItems,
    (_original, [relation]) => `${relation} [REDACTED_NAME]`
  );

  return {
    redactedText,
    redactedItems,
  };
}

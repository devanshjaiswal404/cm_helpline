export type RedactedItemType = 'ID' | 'PHONE' | 'EMAIL' | 'NAME';

export interface RedactedItem {
  type: RedactedItemType;
  placeholder: string;
  original: string;
}

export interface RedactPIIResult {
  redactedText: string;
  redactedItems: RedactedItem[];
}

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const ID_12_DIGIT_PATTERN = /(?<![+\d])\d{4}[-\s]?\d{4}[-\s]?\d{4}(?!\d)/g;
const INDIAN_PHONE_PATTERN =
  /(?<!\d)(?:\+91[\s-]?|91[\s-]|0[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
const NAME_LABEL_PATTERN =
  /(Name|नाम)\s*[:：]\s*([^\r\n,;|।.]+?)(?=\s*(?:[,;|।.\r\n]|$|(?:Phone|Mobile|Email|Address|Mob|Tel|मोबाइल|फोन|पता|क्रमांक)\s*[:：]))/gi;

/**
 * Redacts PII (emails, 12-digit ID numbers, 10-digit Indian mobile numbers,
 * and Name:/नाम: patterns) from raw grievance text before persistence or LLM processing.
 */
export function redactPII(input: string): RedactPIIResult {
  const redactedItems: RedactedItem[] = [];

  const replaceWithRecord = (
    text: string,
    pattern: RegExp,
    type: RedactedItemType,
    placeholder: string
  ): string =>
    text.replace(pattern, (match) => {
      redactedItems.push({ type, placeholder, original: match });
      return placeholder;
    });

  let redactedText = replaceWithRecord(input, EMAIL_PATTERN, 'EMAIL', '[REDACTED_EMAIL]');
  redactedText = replaceWithRecord(redactedText, ID_12_DIGIT_PATTERN, 'ID', '[REDACTED_ID]');
  redactedText = replaceWithRecord(redactedText, INDIAN_PHONE_PATTERN, 'PHONE', '[REDACTED_PHONE]');

  redactedText = redactedText.replace(
    NAME_LABEL_PATTERN,
    (match, label: string, _nameValue: string) => {
      redactedItems.push({
        type: 'NAME',
        placeholder: '[REDACTED_NAME]',
        original: match,
      });
      return `${label}: [REDACTED_NAME]`;
    }
  );

  return {
    redactedText,
    redactedItems,
  };
}

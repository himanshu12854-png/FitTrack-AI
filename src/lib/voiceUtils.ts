const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];

const TENS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
];

function integerToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) {
    const ten = Math.floor(n / 10);
    const rem = n % 10;
    return rem === 0 ? TENS[ten] : `${TENS[ten]}-${ONES[rem]}`;
  }
  if (n < 1000) {
    const hundred = Math.floor(n / 100);
    const rem = n % 100;
    return rem === 0
      ? `${ONES[hundred]} hundred`
      : `${ONES[hundred]} hundred ${integerToWords(rem)}`;
  }
  if (n < 1_000_000) {
    const thousand = Math.floor(n / 1000);
    const rem = n % 1000;
    return rem === 0
      ? `${integerToWords(thousand)} thousand`
      : `${integerToWords(thousand)} thousand ${integerToWords(rem)}`;
  }
  return String(n);
}

/**
 * Converts a numeric string like "245.5" or "1,850.0" into natural spoken words.
 */
export function decimalStringToWords(rawNumber: string): string {
  const cleaned = rawNumber.replace(/,/g, '').trim();
  const [intPartRaw, decPartRaw] = cleaned.split('.');
  const intNum = Number.parseInt(intPartRaw, 10);
  if (Number.isNaN(intNum)) return rawNumber;

  const intWords = integerToWords(intNum);
  if (decPartRaw === undefined || decPartRaw.length === 0) {
    return intWords;
  }

  const decWords = decPartRaw
    .split('')
    .map((digit) => ONES[Number.parseInt(digit, 10)] ?? digit)
    .join(' ');

  return `${intWords} point ${decWords}`;
}

/**
 * Strips markdown, emojis, links, and tables, and converts calorie/macro decimals
 * into natural speech before sending text to SpeechSynthesis.
 */
export function prepareTextForSpeech(text: string): string {
  let cleaned = text;

  // Replace markdown links [label](url) with label, then strip bare URLs
  cleaned = cleaned.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1');
  cleaned = cleaned.replace(/https?:\/\/\S+/gi, '');

  // Strip markdown table dividers and convert column separators into pauses
  cleaned = cleaned.replace(/^\s*\|?[\s:-]+\|[\s|:-]*$/gm, '');
  cleaned = cleaned.replace(/\|/g, ', ');

  // Strip markdown formatting symbols (*, #, `, -, >, ~)
  cleaned = cleaned.replace(/```[\s\S]*?```/g, ' ');
  cleaned = cleaned.replace(/`([^`]+)`/g, '$1');
  cleaned = cleaned.replace(/^[ \t]*[-*+#>]+[ \t]*/gm, '');
  cleaned = cleaned.replace(/[*#_~`]/g, '');

  // Strip emojis and variation selectors
  cleaned = cleaned.replace(
    /[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]/gu,
    ''
  );

  // Convert calorie decimals (e.g., "245.5 kcal" -> "two hundred forty-five point five calories")
  cleaned = cleaned.replace(
    /\b(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*kcals?\b/gi,
    (_, num: string) => `${decimalStringToWords(num)} calories`
  );

  // Convert macro gram decimals (e.g., "32.5 g" -> "thirty-two point five grams")
  cleaned = cleaned.replace(
    /\b(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*g\b/gi,
    (_, num: string) => `${decimalStringToWords(num)} grams`
  );

  return cleaned.replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
}

/**
 * Splits long text into sentence-sized chunks (<= maxLength chars)
 * so Chrome's SpeechSynthesis does not cut off mid-utterance.
 */
export function splitIntoSpeechChunks(text: string, maxLength = 180): string[] {
  if (!text) return [];
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = sentence.split(/\s+/);
      let part = '';
      for (const word of words) {
        const candidate = part ? `${part} ${word}` : word;
        if (candidate.length > maxLength && part) {
          chunks.push(part);
          part = word;
        } else {
          part = candidate;
        }
      }
      if (part) chunks.push(part);
      continue;
    }

    const combined = current ? `${current} ${sentence}` : sentence;
    if (combined.length > maxLength && current) {
      chunks.push(current);
      current = sentence;
    } else {
      current = combined;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

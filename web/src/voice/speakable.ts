// Text as it should be SPOKEN, which is not always how it is shown.
// Most Hinglish speakers say numbers in English ("ninety-two calories"), while a Hindi voice reads "92" as
// "बानवे", which many people do not follow. So numbers become English words unless Hindi numbers are chosen,
// and short units are spelled out ("10.8 g" -> "10.8 gram"). No imports, so it can be checked on its own.

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Whole number in Indian-English words: 92 -> "ninety-two", 125000 -> "one lakh twenty-five thousand". */
export function numberWords(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  const part = (unit: number, name: string) => {
    const rest = n % unit;
    return `${numberWords(Math.floor(n / unit))} ${name}${rest ? ` ${numberWords(rest)}` : ''}`;
  };
  if (n < 1000) return part(100, 'hundred');
  if (n < 100000) return part(1000, 'thousand');
  if (n < 10000000) return part(100000, 'lakh');
  return String(n); // too big to matter for a food diary
}

/** "10.8" -> "ten point eight", "1,573" -> "one thousand five hundred seventy-three". */
function numberToEnglish(raw: string): string {
  const [whole, frac] = raw.replace(/,/g, '').split('.');
  const head = numberWords(Number(whole));
  return frac ? `${head} point ${[...frac].map((d) => ONES[Number(d)]).join(' ')}` : head;
}

export type NumberStyle = 'en' | 'hi';

export function speakable(text: string, numbers: NumberStyle = 'en'): string {
  let out = text
    .replace(/(\d)\s?kcal\b/gi, '$1 calories')
    .replace(/(\d)\s?g\b/g, '$1 gram')
    // Water and drinks: always the full word, never "milli" or "em el".
    .replace(/(\d)\s?ml\b/gi, '$1 millilitre')
    .replace(/(\d)\s?मिली(?!लीटर)/g, '$1 मिलीलीटर');
  if (numbers === 'en') out = out.replace(/\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, numberToEnglish);
  return out;
}

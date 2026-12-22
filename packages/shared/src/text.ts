/**
 * Lowercase words, accents dropped, "&" read as "and", punctuation removed without a space
 * ("L.L.C." → "llc", "T-shirts" → "tshirts"). Used for supplier keys and keyword matching,
 * so both read text the same way.
 */
export function textWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);
}

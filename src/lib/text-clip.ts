export function clipAtBoundary(value: string, max: number): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  const slice = cleaned.slice(0, max);
  const sentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("; "), slice.lastIndexOf(": "));
  if (sentence >= Math.floor(max * 0.45)) return `${slice.slice(0, sentence + 1).trim()}…`;
  const space = slice.lastIndexOf(" ");
  const clipped = (space > 12 ? slice.slice(0, space) : slice).trim();
  return `${clipped.replace(/[.,;:]+$/, "")}…`;
}

export function completeExcerpt(pageText: string, quote: string, max = 280): string {
  const haystack = pageText.replace(/\s+/g, " ");
  const needle = quote.replace(/\s+/g, " ").trim();
  const index = haystack.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return clipAtBoundary(needle, max);
  const start = Math.max(0, haystack.lastIndexOf(". ", index) + 1);
  const endMatch = haystack.slice(index + needle.length).search(/[.!?](?:\s|$)/);
  const end = endMatch >= 0 ? index + needle.length + endMatch + 1 : Math.min(haystack.length, index + Math.max(needle.length, max));
  const sentence = haystack.slice(start, end).trim();
  if (sentence.length <= max) return sentence;
  return clipAtBoundary(sentence, max);
}

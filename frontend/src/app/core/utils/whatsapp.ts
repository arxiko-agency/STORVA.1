/** Builds a wa.me order link. Returns null when the store has no usable number. */
export function whatsappOrderLink(number: string | null | undefined, lines: string[]): string | null {
  let digits = (number ?? '').replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`; // Indian number saved without country code
  if (digits.length < 11 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

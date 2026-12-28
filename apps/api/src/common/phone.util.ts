/**
 * Normalizes a phone number string into E.164 digits without '+'.
 * Examples:
 *  - "0812-3456-7890" -> "6281234567890" (default country code 62)
 *  - "+62 812 3456 7890" -> "6281234567890"
 *  - "6281234567890@s.whatsapp.net" -> "6281234567890"
 */
export function normalizePhoneNumber(
  raw: string,
  defaultCountryCode = '62',
): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // Preserve group and WhatsApp LID JIDs as-is
  if (trimmed.endsWith('@g.us') || trimmed.endsWith('@lid')) {
    return trimmed;
  }

  const withoutJid = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  const digits = withoutJid.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('0')) {
    return `${defaultCountryCode}${digits.slice(1)}`;
  }

  return digits;
}

export function toBaileysJid(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (
    trimmed.endsWith('@g.us') ||
    trimmed.endsWith('@s.whatsapp.net') ||
    trimmed.endsWith('@lid')
  ) {
    return trimmed;
  }
  const normalized = normalizePhoneNumber(trimmed);
  return `${normalized}@s.whatsapp.net`;
}

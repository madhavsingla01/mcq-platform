export function attemptDevice(userAgent: string | undefined, mobileHint: string | undefined) {
  const agent = userAgent?.slice(0, 512) ?? '';
  if (/\b(?:Smart-TV|Android TV|GoogleTV|HbbTV|PlayStation|Xbox)\b/i.test(agent)) return 'unknown';
  if (/\b(?:iPad|Tablet|Kindle|Silk)\b/i.test(agent)) return 'tablet';
  if (mobileHint === '?1' || /\b(?:Mobile|iPhone|iPod)\b/i.test(agent)) return 'phone';
  if (/\bAndroid\b/i.test(agent)) return 'tablet';
  if (/\b(?:Windows NT|Macintosh|CrOS|X11|Linux x86_64)\b/i.test(agent)) return 'desktop';
  return 'unknown';
}

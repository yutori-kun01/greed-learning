/**
 * Escapes text for an HTML body or a quoted attribute. For values a person
 * typed (a display name, an address) that go into email HTML: without it a
 * name such as `<a href="…">` turns the site's own mail into a phishing link.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

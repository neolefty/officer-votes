/** The plain invite link, as shown on screen. */
export function getShareUrl(origin: string, code: string): string {
  return `${origin}/e/${code}`;
}

/**
 * The invite link to hand to another device: put on the clipboard, or encoded in the QR code.
 *
 * On a PR preview the access gate's `pp` cookie holds the preview key (see
 * https://github.com/neolefty/pr-preview). This link carries it so it opens on other devices;
 * the link shown on screen stays as it looks in production, where there is no such cookie.
 */
export function getCopyUrl(shareUrl: string, cookie: string): string {
  const previewKey = cookie.match(/(?:^|; )pp=([^;]+)/)?.[1];
  return previewKey ? `${shareUrl}?pp=${previewKey}` : shareUrl;
}

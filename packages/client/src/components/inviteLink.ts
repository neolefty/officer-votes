/**
 * The invite link to put on the clipboard.
 *
 * On a PR preview the access gate's `pp` cookie holds the preview key (see
 * scripts/preview/README.md). The copied link carries it so it opens on other devices;
 * the link shown on screen stays as it looks in production, where there is no such cookie.
 */
export function getCopyUrl(shareUrl: string, cookie: string): string {
  const previewKey = cookie.match(/(?:^|; )pp=([^;]+)/)?.[1];
  return previewKey ? `${shareUrl}?pp=${previewKey}` : shareUrl;
}

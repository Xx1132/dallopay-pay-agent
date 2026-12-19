// The Merry Shipmas preview frames the public demo pages. Only the landing page and the testnet checkout allow it,
// and only from that one origin: they hold no session, no cookie and no account, so being framed exposes nothing.
// Every other page (404, anything added later) keeps frame-ancestors 'none'.
export const PREVIEW_FRAME_ORIGIN = 'https://app.merryshipmas.com';
export const frameAncestors = (framable) => (framable ? `frame-ancestors ${PREVIEW_FRAME_ORIGIN}` : "frame-ancestors 'none'");

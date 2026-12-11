// Cana Bids design tokens. Mirrors the website so the app feels like the
// same product.
// Restrained, premium palette: mostly neutrals and navy, with teal reserved for
// ACTION only (buttons + the Generate FAB). No rainbow category colours.
export const c = {
  navy: '#0B1D30',     // primary navy (headings, icons, primary text)
  navy2: '#10283F',    // deep secondary navy
  ink: '#0B1D30',      // main body text (same as navy per the design system)
  cyan: '#00C9E0',     // LOGO ONLY (brand mandate: the "Bids" mark)
  teal: '#00AABC',     // Cana turquoise, used only for action
  // Buttons and the Generate button use the action turquoise, so they all match.
  brand: '#00AABC',
  muted: '#68788A',    // secondary text
  muted2: '#9AA7B3',   // hints, meta, captions
  line: '#E2E8EE',     // hairline borders
  line2: '#EFF2F5',    // lighter dividers
  bg: '#F5F7F9',       // premium off white page background
  white: '#FFFFFF',
  good: '#009B77',     // status: success / complete
  goodBg: '#E4F4EF',
  amber: '#B7791F',    // status: warning / urgency
  err: '#DC2626',      // status: error / destructive
  errBg: '#FDECEC',
  tealBg: '#EFF3F6',   // neutral light surface
};

// Typography scale. Weights stay at 600-700 (no heavier) for a restrained,
// corporate feel: big page headings 24-26/700, section 17-19/600-700, card
// 15-17/600, body 14-15, secondary 12-13.
export const t = {
  h1: { fontSize: 25, fontWeight: '700', color: c.navy },
  h2: { fontSize: 18, fontWeight: '700', color: c.navy },
  title: { fontSize: 16, fontWeight: '600', color: c.navy },
  body: { fontSize: 14, color: c.ink },
  small: { fontSize: 12.5, color: c.muted },
  tiny: { fontSize: 11, color: c.muted2 },
};

// Shared radii and page spacing, so cards, buttons and pages stay consistent.
export const r = { card: 12, btn: 10, pill: 999 };
export const sp = { page: 16 };

export const card = {
  backgroundColor: c.white,
  borderWidth: 1,
  borderColor: c.line,
  borderRadius: r.card,
  padding: 14,
  marginBottom: 12,
};

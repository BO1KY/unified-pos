// Brand colour: one value per business, used by the POS, back office, receipts and the website.
// Everything reads two CSS variables, --brand and --brand-dark, so this file is the only place the
// derivation lives. Pure functions only, so the same code runs on the server and in the browser.

export const DEFAULT_BRAND = "#0a7fc7";

export const isHexColor = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);

// WCAG relative luminance of a #rrggbb colour (0 black .. 1 white).
function luminance(hex: string) {
  const channel = (shift: number) => {
    const c = ((parseInt(hex.slice(1), 16) >> shift) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

// Buttons use white text on the brand colour. Reject colours where that text would be hard to read
// (contrast below 3:1, the WCAG minimum for large bold text).
export const isReadableWithWhite = (hex: string) => (1.05 / (luminance(hex) + 0.05)) >= 3;

// A darker shade for hover states and headers: the colour mixed with black.
export function darken(hex: string, amount = 0.36): string {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount)).toString(16).padStart(2, "0");
  return `#${part(16)}${part(8)}${part(0)}`;
}

// The CSS variables for a business colour. Anything missing or invalid falls back to the default.
export function brandVars(hex: string | null | undefined): Record<string, string> {
  const brand = hex && isHexColor(hex) ? hex.toLowerCase() : DEFAULT_BRAND;
  return { "--brand": brand, "--brand-dark": darken(brand) };
}

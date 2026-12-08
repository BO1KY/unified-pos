// Font choices the admin can pick. Only system font stacks are used, so the
// site and receipts render the same offline with no external font downloads.
export const BRAND_FONTS = {
  system: { label: "Modern (sans-serif)", stack: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' },
  serif: { label: "Classic (serif)", stack: 'Georgia, "Times New Roman", Times, serif' },
  mono: { label: "Technical (monospace)", stack: 'ui-monospace, Menlo, Consolas, "Courier New", monospace' },
} as const;

export const RECEIPT_FONTS = {
  mono: { label: "Monospace (classic thermal)", stack: 'ui-monospace, Menlo, Consolas, "Courier New", monospace' },
  sans: { label: "Sans-serif", stack: 'ui-sans-serif, system-ui, Arial, sans-serif' },
  serif: { label: "Serif", stack: 'Georgia, "Times New Roman", Times, serif' },
} as const;

export type BrandFontKey = keyof typeof BRAND_FONTS;
export type ReceiptFontKey = keyof typeof RECEIPT_FONTS;

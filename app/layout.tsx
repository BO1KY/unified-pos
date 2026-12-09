import type { CSSProperties } from "react";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { prisma } from "../lib/db";
import { brandVars, DEFAULT_BRAND } from "../lib/color";

// The brand colour is read from the database on each request, so a change in Staff & settings shows
// on the next page load. Nothing here is prerendered, which also keeps `next build` free of DB access.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Store", template: "%s | Store" },
  description: "Shop, point of sale and back office in one system.",
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg" },
};

async function currentBrand() {
  try {
    const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" }, select: { brandColor: true } });
    return business?.brandColor ?? DEFAULT_BRAND;
  } catch {
    // If the database is unreachable the page still renders, in the default colour.
    return DEFAULT_BRAND;
  }
}

export async function generateViewport(): Promise<Viewport> {
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: await currentBrand(),
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const style = brandVars(await currentBrand()) as CSSProperties;
  return (
    <html lang="en" style={style}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}

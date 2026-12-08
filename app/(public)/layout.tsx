import Link from "next/link";
import { prisma } from "../../lib/db";
import { BRAND_FONTS, type BrandFontKey } from "../../lib/fonts";

export const dynamic = "force-dynamic";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" } });
  const font = BRAND_FONTS[(business?.brandFont ?? "system") as BrandFontKey].stack;
  return (
    <div className="flex min-h-screen flex-col" style={{ fontFamily: font }}>
      <header className="bg-[var(--brand)] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <Link href="/" className="flex items-center gap-3 text-lg font-bold">
            {business?.logoUrl && <img src={business.logoUrl} alt="" className="h-9 max-w-[140px] object-contain" />}
            {business?.name ?? "Store"}
          </Link>
          <nav className="flex gap-5 text-sm font-medium">
            <Link href="/products" className="hover:underline">Products</Link>
            <Link href="/about" className="hover:underline">About</Link>
            <Link href="/contact" className="hover:underline">Contact</Link>
            <Link href="/login" className="rounded bg-white/15 px-3 py-1 hover:bg-white/25">Staff login</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-slate-500">
          <p>{business?.name}{business?.address ? ` · ${business.address}` : ""}</p>
          <p>{business?.phone ?? ""} {business?.email ? `· ${business.email}` : ""}</p>
        </div>
      </footer>
    </div>
  );
}

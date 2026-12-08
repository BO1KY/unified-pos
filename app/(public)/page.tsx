import Link from "next/link";
import { prisma } from "../../lib/db";
import { formatMoney } from "../../lib/money";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" } });
  const featured = await prisma.product.findMany({
    where: { isPublicOnWebsite: true, isActive: true },
    orderBy: { name: "asc" },
    take: 6,
  });
  return (
    <div className="space-y-12">
      <section className="rounded-2xl bg-white p-8 shadow-sm sm:p-12">
        <h1 className="text-3xl font-bold sm:text-4xl">{business?.name}</h1>
        <p className="mt-3 max-w-2xl text-lg text-slate-600">{business?.tagline}</p>
        <div className="mt-6 flex gap-3">
          <Link href="/products" className="rounded-lg bg-[var(--brand)] px-5 py-2.5 font-semibold text-white">Browse products</Link>
          <Link href="/contact" className="rounded-lg border border-slate-300 px-5 py-2.5 font-semibold">Get in touch</Link>
        </div>
      </section>
      <section>
        <h2 className="mb-4 text-xl font-semibold">Featured</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {featured.map((p) => (
            <article key={p.id} className="rounded-xl bg-white p-5 shadow-sm">
              <h3 className="font-semibold">{p.name}</h3>
              {p.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{p.description}</p>}
              <p className="mt-3 text-lg font-bold text-[var(--brand-dark)]">{formatMoney(p.sellingPrice, business?.currencySymbol)}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

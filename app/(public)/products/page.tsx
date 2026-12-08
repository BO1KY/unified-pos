import { prisma } from "../../../lib/db";
import { formatMoney } from "../../../lib/money";

export const dynamic = "force-dynamic";

export const metadata = { title: "Products" };

// Public catalogue. Shows price and availability only; never cost or exact stock counts.
export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" } });
  const products = await prisma.product.findMany({
    where: {
      isPublicOnWebsite: true,
      isActive: true,
      ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    },
    orderBy: { name: "asc" },
    include: { stock: true },
  });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">Products</h1>
        <form className="flex gap-2">
          <input name="q" defaultValue={q} placeholder="Search products" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button className="rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white">Search</button>
        </form>
      </div>
      {products.length === 0 && <p className="text-slate-500">No products match your search.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((p) => {
          const inStock = p.stock.reduce((s, r) => s + r.quantity, 0) > 0;
          return (
            <article key={p.id} className="flex flex-col rounded-xl bg-white p-5 shadow-sm">
              <h2 className="font-semibold">{p.name}</h2>
              <p className="text-xs text-slate-400">SKU {p.sku}</p>
              {p.description && <p className="mt-2 text-sm text-slate-500">{p.description}</p>}
              <div className="mt-auto flex items-center justify-between pt-4">
                <span className="text-lg font-bold text-[var(--brand-dark)]">{formatMoney(p.sellingPrice, business?.currencySymbol)}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${inStock ? "bg-green-100 text-green-800" : "bg-slate-200 text-slate-600"}`}>
                  {inStock ? "In stock" : "Out of stock"}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

import { prisma } from "../../../../../lib/db";
import { ok, publicPreflight, route } from "../../../../../lib/http";

// Public catalogue: only items flagged for the website. Never returns cost or exact stock counts.
export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams.get("q")?.trim();
  const products = await prisma.product.findMany({
    where: {
      isPublicOnWebsite: true,
      isActive: true,
      ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    },
    orderBy: { name: "asc" },
    take: 200,
    select: {
      id: true, sku: true, name: true, description: true, sellingPrice: true, imageUrl: true, categoryId: true,
      stock: { select: { quantity: true } },
    },
  });
  return ok(
    products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      description: p.description,
      price: p.sellingPrice,
      imageUrl: p.imageUrl,
      categoryId: p.categoryId,
      inStock: p.stock.reduce((s, r) => s + r.quantity, 0) > 0,
    })),
  );
}, { cors: true });

export const OPTIONS = publicPreflight;

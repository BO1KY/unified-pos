import type { Product } from "@prisma/client";
import type { Role } from "./auth";
import { can } from "./rbac";

// Strips cost_price for roles that must not see it. Every product response goes through here.
export function productDto(p: Product, role: Role, stock?: number) {
  const { costPrice, taxRate, ...rest } = p;
  return {
    ...rest,
    taxRate: Number(taxRate),
    stock: stock ?? null,
    ...(can.seeCostPrice(role) ? { costPrice } : {}),
  };
}

import type { Role } from "./auth";

// Central permission map. Routes call these instead of comparing roles inline,
// so the policy lives in one place.
export const can = {
  seeCostPrice: (role: Role) => role !== "CASHIER",
  seeProfitReports: (role: Role) => role !== "CASHIER",
  manageProducts: (role: Role) => role !== "CASHIER",
  adjustStock: (role: Role) => role !== "CASHIER",
  refundOrVoid: (role: Role) => role !== "CASHIER",
  manageUsers: (role: Role) => role === "ADMIN",
  manageBusiness: (role: Role) => role === "ADMIN",
  manageCustomers: (role: Role) => role !== "CASHIER",
  // Cashiers take cash at the till, including money received on a customer account.
  takeAccountPayments: (_role: Role) => true,
  // Managers log what the shop spends. Only admins remove an expense again.
  recordExpenses: (role: Role) => role !== "CASHIER",
} as const;

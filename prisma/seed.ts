import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { makePinVerifier } from "../lib/pin";

const prisma = new PrismaClient();

// Idempotent: safe to run on every container start. Does nothing if a business already exists.
async function main() {
  if (await prisma.business.findFirst()) {
    console.log("Seed skipped: data already present");
    return;
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMeNow!2026";
  const cashierEmail = process.env.SEED_CASHIER_EMAIL ?? "cashier@example.com";
  const cashierPassword = process.env.SEED_CASHIER_PASSWORD ?? "ChangeMeNow!2026";

  const business = await prisma.business.create({
    data: {
      name: "Sample Corner Shop",
      currencySymbol: "$",
      taxId: "TAX-000-000",
      timezone: "UTC",
      tagline: "Fresh bakes, everyday essentials",
      about: "A neighbourhood shop with fresh bakes, drinks and everyday essentials.",
      phone: "+1 555 0100",
      email: "hello@example.com",
      address: "1 Main Street",
      receiptHeader: "Thank you for shopping with us",
      receiptFooter: "Returns accepted within 7 days with receipt",
    },
  });

  const branch = await prisma.branch.create({
    data: { businessId: business.id, code: "MAIN", name: "Main Branch", address: "1 Main Street", phone: "+1 555 0100" },
  });

  const [admin, cashier] = await Promise.all([
    prisma.user.create({
      data: {
        businessId: business.id,
        branchId: branch.id,
        name: "Admin",
        email: adminEmail,
        passwordHash: await bcrypt.hash(adminPassword, 12),
        pinCodeHash: await bcrypt.hash("1234", 10),
        pinVerifier: await makePinVerifier("1234"),
        role: "ADMIN",
      },
    }),
    prisma.user.create({
      data: {
        businessId: business.id,
        branchId: branch.id,
        name: "Cashier",
        email: cashierEmail,
        passwordHash: await bcrypt.hash(cashierPassword, 12),
        pinCodeHash: await bcrypt.hash("0000", 10),
        pinVerifier: await makePinVerifier("0000"),
        role: "CASHIER",
      },
    }),
  ]);

  const [bakery, drinks, grocery] = await Promise.all(
    ["Bakery", "Drinks", "Grocery"].map((name) => prisma.category.create({ data: { businessId: business.id, name } })),
  );

  const products = [
    { sku: "BK-001", name: "Cinnamon Roll", cat: bakery, cost: 180, price: 435, tax: 14, barcode: "600000000001" },
    { sku: "BK-002", name: "Butter Croissant", cat: bakery, cost: 150, price: 360, tax: 14, barcode: "600000000002" },
    { sku: "BK-003", name: "Sourdough Loaf", cat: bakery, cost: 300, price: 650, tax: 0, barcode: "600000000003" },
    { sku: "DR-001", name: "Espresso", cat: drinks, cost: 60, price: 250, tax: 14, barcode: "600000000004" },
    { sku: "DR-002", name: "Cold Brew 330ml", cat: drinks, cost: 120, price: 350, tax: 14, barcode: "600000000005" },
    { sku: "DR-003", name: "Orange Juice 1L", cat: drinks, cost: 220, price: 420, tax: 0, barcode: "600000000006" },
    { sku: "GR-001", name: "Free Range Eggs (6)", cat: grocery, cost: 320, price: 540, tax: 0, barcode: "600000000007" },
    { sku: "GR-002", name: "Whole Milk 1L", cat: grocery, cost: 140, price: 230, tax: 0, barcode: "600000000008" },
    { sku: "GR-003", name: "Olive Oil 500ml", cat: grocery, cost: 690, price: 1050, tax: 14, barcode: "600000000009" },
    { sku: "GR-004", name: "Raw Honey 340g", cat: grocery, cost: 480, price: 790, tax: 14, barcode: "600000000010" },
  ];

  for (const [i, p] of products.entries()) {
    const product = await prisma.product.create({
      data: {
        businessId: business.id,
        categoryId: p.cat.id,
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        costPrice: p.cost,
        sellingPrice: p.price,
        taxRate: p.tax,
        isPublicOnWebsite: i < 8,
        trackInventory: true,
      },
    });
    const qty = 20 + i * 2;
    await prisma.productStock.create({ data: { productId: product.id, branchId: branch.id, quantity: qty } });
    await prisma.stockLedger.create({
      data: {
        productId: product.id,
        branchId: branch.id,
        userId: admin.id,
        movementType: "PURCHASE_RECEIPT",
        quantityChange: qty,
        unitCost: p.cost,
        notes: "Opening stock (seed)",
      },
    });
  }

  console.log(`Seeded business "${business.name}" with 2 users, 3 categories, ${products.length} products.`);
  console.log(`Admin login: ${adminEmail}  (password from SEED_ADMIN_PASSWORD)`);
  console.log(`Cashier login: ${cashierEmail}  (password from SEED_CASHIER_PASSWORD)`);
  void cashier;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

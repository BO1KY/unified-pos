import { prisma } from "../../../../../lib/db";
import { ApiError, ok, publicPreflight, route } from "../../../../../lib/http";

// Public business profile for the website, the embed widget and merged sites. It carries only what a
// visitor should see: never the tax ID, receipt settings or permissions.
export const GET = route(async () => {
  const business = await prisma.business.findFirst({
    orderBy: { createdAt: "asc" },
    select: {
      name: true, tagline: true, about: true, phone: true, email: true, address: true,
      logoUrl: true, brandFont: true, brandColor: true, currencySymbol: true,
    },
  });
  if (!business) throw new ApiError(404, "Business not set up");
  return ok(business);
}, { cors: true });

export const OPTIONS = publicPreflight;

import { prisma } from "../../../lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "About" };

export default async function AboutPage() {
  const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" } });
  return (
    <article className="prose max-w-2xl">
      <h1 className="text-2xl font-bold">About {business?.name}</h1>
      <p className="mt-4 whitespace-pre-line text-slate-700">{business?.about}</p>
      {business?.address && <p className="mt-6 text-slate-600">Visit us: {business.address}</p>}
    </article>
  );
}

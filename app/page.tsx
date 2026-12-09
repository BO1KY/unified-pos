import { redirect } from "next/navigation";

// The ERP has no storefront. The website is a separate project (website/) or an embedded widget on the
// business's own site, both of which use the public API. The root of the ERP goes to staff sign-in.
export default function Home() {
  redirect("/login");
}

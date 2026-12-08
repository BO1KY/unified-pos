import ContactForm from "./ContactForm";

export const metadata = { title: "Contact" };

export default function ContactPage() {
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold">Contact us</h1>
      <p className="mb-6 mt-2 text-slate-600">Send us a question about products, orders or opening times.</p>
      <ContactForm />
    </div>
  );
}

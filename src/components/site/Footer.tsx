import Link from "next/link";
import { site } from "@/config/site";
import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-sand bg-linen">
      <div className="container-page grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-sm text-sm leading-relaxed text-cocoa">{site.description}</p>
        </div>
        <div className="space-y-2 text-sm text-cocoa">
          <p className="eyebrow mb-3">Find us</p>
          <p>{site.address.street}</p>
          <p>
            {site.address.city} {site.address.postcode}
          </p>
          <p>{site.phone}</p>
        </div>
        <div className="space-y-2 text-sm text-cocoa">
          <p className="eyebrow mb-3">Studio</p>
          <p>
            <Link href="/book" className="hover:text-clay">Book an appointment</Link>
          </p>
          <p>
            <Link href="/admin" className="hover:text-clay">Staff login</Link>
          </p>
          <p>{site.instagram}</p>
        </div>
      </div>
      <div className="border-t border-sand">
        <p className="container-page py-5 text-xs text-taupe">
          Maison Lune is a fictional salon built as a portfolio project. Names, prices and bookings are illustrative.
        </p>
      </div>
    </footer>
  );
}

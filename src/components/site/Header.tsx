import Link from "next/link";
import { Logo } from "./Logo";

const nav = [
  { href: "/#services", label: "Services" },
  { href: "/#team", label: "Team" },
  { href: "/#visit", label: "Visit" },
];

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-sand/70 bg-ivory/85 backdrop-blur-md">
      <div className="container-page flex h-16 items-center justify-between gap-6">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-8 text-sm text-cocoa md:flex">
          {nav.map((item) => (
            <Link key={item.href} href={item.href} className="transition-colors hover:text-clay">
              {item.label}
            </Link>
          ))}
        </nav>
        <Link href="/book" className="btn btn-primary !px-5 !py-2.5">
          Book now
        </Link>
      </div>
    </header>
  );
}

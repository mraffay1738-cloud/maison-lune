import Link from "next/link";
import { site } from "@/config/site";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`group inline-flex items-center gap-2.5 ${className}`} aria-label={`${site.name} home`}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
        <circle cx="16" cy="16" r="15" className="fill-espresso" />
        <circle cx="20" cy="13" r="10" className="fill-ivory transition-transform duration-500 group-hover:-translate-x-0.5" />
      </svg>
      <span className="font-serif text-xl tracking-tight">
        Maison <span className="italic text-clay">Lune</span>
      </span>
    </Link>
  );
}

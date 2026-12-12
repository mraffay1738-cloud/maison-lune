import type { Metadata } from "next";
import { Logo } from "@/components/site/Logo";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Staff login", robots: { index: false } };

export default function LoginPage() {
  return (
    <div className="grid flex-1 place-items-center px-5 py-16">
      <div className="w-full max-w-sm">
        <Logo />
        <div className="mt-8 rounded-3xl border border-sand bg-white p-8">
          <h1 className="font-serif text-3xl tracking-tight">Studio login</h1>
          <p className="mt-2 mb-7 text-sm text-cocoa">Manage today&apos;s appointments.</p>
          <LoginForm />
        </div>
        {process.env.NEXT_PUBLIC_DEMO_MODE !== "false" && (
          <p className="mt-6 rounded-2xl bg-linen px-5 py-4 text-sm text-cocoa">
            <strong className="font-semibold text-espresso">Demo login:</strong> owner@maisonlune.example /
            maison-demo-2026
          </p>
        )}
      </div>
    </div>
  );
}

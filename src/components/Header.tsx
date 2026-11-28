
import { Plane } from "lucide-react";
import Link from "next/link";

export default function Header() {
  return (
    <header className="sticky top-0 z-50 bg-accent text-accent-ink">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">

        <Link href="/" className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[--radius-sm] bg-accent-badge">
            <Plane className="size-4" aria-hidden="true" />
          </span>

          <div>
            <h1 className="text-[15px] font-semibold leading-tight tracking-tight">
              Flight Risk Predictor
            </h1>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="flex items-center gap-4 text-sm">
          <Link href="/" className="hover:underline">
            Home
          </Link>
          <Link href="/about" className="hover:underline">
            What We Do
          </Link>
          <Link href="/about-us" className="hover:underline">
            About Us
          </Link>
        </nav>

      </div>
    </header>
  );
}

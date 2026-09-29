import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Flight Risk Predictor",
  description:
    "Predicts flight delay, cancellation and diversion risk. SE 4485 Group 5 — RTX.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

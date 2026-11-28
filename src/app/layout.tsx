import type { Metadata } from "next";
import "./globals.css";
import Header from "@/components/Header";
import { SidePanelAssistant } from "@/components/assistant/shells";
import { LookupStateProvider } from "@/components/lookup-state";

export const metadata: Metadata = {
  title: "Flight Risk Predictor",
  description:
    "Predicts flight delay probability.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased" data-theme="light">
      <body className="min-h-full flex flex-col">
        {/* Above the pages, so the lookup and the conversation survive switching pages. */}
        <LookupStateProvider>
          <Header />
          <SidePanelAssistant>{children}</SidePanelAssistant>
        </LookupStateProvider>
      </body>
    </html>
  );
}

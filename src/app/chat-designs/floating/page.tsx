import type { Metadata } from "next";
import Home from "@/app/page";
import { FloatingAssistant } from "@/components/assistant/shells";

export const metadata: Metadata = { title: "Assistant · Design C (floating)" };

/** The real home page, with a floating launcher in the corner. */
export default function Page() {
  return (
    <FloatingAssistant>
      <Home />
    </FloatingAssistant>
  );
}

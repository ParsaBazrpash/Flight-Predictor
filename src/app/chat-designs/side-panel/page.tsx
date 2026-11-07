import type { Metadata } from "next";
import Home from "@/app/page";
import { SidePanelAssistant } from "@/components/assistant/shells";

export const metadata: Metadata = { title: "Assistant · Design B (side panel)" };

/** The real home page, with the assistant docked alongside it. */
export default function Page() {
  return (
    <SidePanelAssistant>
      <Home />
    </SidePanelAssistant>
  );
}

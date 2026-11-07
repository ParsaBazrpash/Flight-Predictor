import type { Metadata } from "next";
import { FullPageAssistant } from "@/components/assistant/shells";

export const metadata: Metadata = { title: "Assistant · Design A (full page)" };

export default function Page() {
  return <FullPageAssistant />;
}

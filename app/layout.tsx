import type { Metadata } from "next";
import { AppShell } from "../components/app-shell";
import { ToolkitProvider } from "../components/toolkit-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AI Homelab Toolkit",
    template: "%s · AI Homelab Toolkit",
  },
  description: "Local-first tools for planning, comparing, and deploying private AI infrastructure"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <ToolkitProvider>
          <AppShell>{children}</AppShell>
        </ToolkitProvider>
      </body>
    </html>
  );
}

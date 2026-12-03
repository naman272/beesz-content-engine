import type { Metadata } from "next";
import Nav from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = { title: "Beesz engine", description: "Content engine activity, growth and knowledge bank" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><div className="shell"><Nav />{children}</div></body>
    </html>
  );
}

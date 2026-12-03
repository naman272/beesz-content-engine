import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Nav from "@/components/Nav";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = { title: "Beesz engine", description: "Content engine activity, growth, competitors and knowledge bank",
  icons: { icon: "/logo.svg" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#fffefc" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body><div className="app"><Nav /><div className="content">{children}</div></div></body>
    </html>
  );
}

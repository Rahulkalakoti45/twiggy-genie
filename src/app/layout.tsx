import type { Metadata } from "next";
import { Anek_Devanagari, Geist_Mono, Hanken_Grotesk } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

// Anek covers Latin and Devanagari in one design, so Hindi and English match.
const display = Anek_Devanagari({ variable: "--font-anek", subsets: ["latin", "latin-ext", "devanagari"] });
const body = Hanken_Grotesk({ variable: "--font-hanken", subsets: ["latin", "latin-ext"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Twiggy Genie",
  description: "Order food by chatting: here, or from any AI assistant over MCP.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}

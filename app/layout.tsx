import type { Metadata } from "next";
import { Anton, IBM_Plex_Mono, Inter } from "next/font/google";
import "./globals.css";

const display = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
  display: "swap",
});

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SpareAid — The right part. Before the line stops.",
  description:
    "SpareAid finds nearby industrial spare parts, validates technical compatibility and confirms physical availability before you make a sourcing decision.",
  openGraph: {
    title: "SpareAid — The right part. Before the line stops.",
    description:
      "Industrial spare-parts discovery and physical verification. AI reads the mess. Rules decide the match. Engineers approve. Holders confirm the shelf.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}

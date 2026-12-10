import type { Metadata } from "next";
import { Lato } from "next/font/google";
import "./globals.css";

const lato = Lato({
  subsets: ["latin"],
  weight: ["400", "700", "900"],
  variable: "--font-lato",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AIESEC LCAU · Asset Management",
  description: "Asset inventory, event requests, and custody tracking for AIESEC LCAU.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`h-full ${lato.variable}`}>
      <body className="min-h-full flex flex-col bg-[#F5F6F8] text-[#1E252B] antialiased font-sans">
        {children}
      </body>
    </html>
  );
}

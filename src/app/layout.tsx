import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { ScaleNormalizer } from "@/components/ScaleNormalizer";

export const metadata: Metadata = {
  title: "Maze Events",
  description: "Track B2B event sponsors and changes",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased font-sans">
        <ScaleNormalizer />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

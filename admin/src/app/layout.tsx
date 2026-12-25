import type { Metadata } from "next";
import "./globals.css";
import { ConsentAnalytics } from "@/components/consent-analytics";
import { OG_IMAGE } from "@/lib/og-image";
import { geistMono, geistSans } from "./fonts";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://klangradar.com"),
  title: { default: "Klangradar", template: "%s | Klangradar" },
  description: "Redaktions-Dashboard für Klangradar",
  openGraph: {
    type: "website",
    siteName: "Klangradar",
    locale: "de_DE",
    images: [OG_IMAGE],
  },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full"><ConsentAnalytics />{children}</body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

// Every page reads SQLite or env at request time; never prerender at build.
export const dynamic = "force-dynamic";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Bundled so Telugu and Hindi render the same on every machine, with no font download at runtime.
const notoTe = localFont({ src: "../../fonts/NotoSansTelugu-Regular.ttf", variable: "--font-noto-te", display: "swap" });
const notoDeva = localFont({ src: "../../fonts/NotoSansDevanagari-Regular.ttf", variable: "--font-noto-deva", display: "swap" });

export const metadata: Metadata = {
  title: "SARBAK",
  description: "Saboot Rahega, Bas Kaho. Rider ka Black Box: a delivery rider's photo and voice, sealed as proof.",
};

export const viewport: Viewport = { themeColor: "#f6f3ee", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${notoTe.variable} ${notoDeva.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

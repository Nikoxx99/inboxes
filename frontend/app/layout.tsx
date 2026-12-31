import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { InkFilters } from "@/components/ink";

import "./globals.css";
import "./blood.css";
import "./inboxes.css";

const ui = localFont({
  variable: "--blood-ui",
  src: [
    { path: "./fonts/openmono-kinky-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/openmono-kinky-400i.woff2", weight: "400", style: "italic" },
    { path: "./fonts/openmono-brand-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/openmono-brand-700.woff2", weight: "700", style: "normal" },
  ],
});
const cond = localFont({ variable: "--blood-cond", src: "./fonts/openmono-cond-500.woff2", weight: "500" });
const poster = localFont({ variable: "--blood-poster", src: "./fonts/anton-400.woff2", weight: "400" });

export const metadata: Metadata = {
  title: "Inboxes - The missing inbox for Resend",
  description: "Multi-tenant email client built on Resend",
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    title: "Inboxes",
    statusBarStyle: "default",
  },
  icons: {
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
    { media: "(prefers-color-scheme: light)", color: "#f3f0ea" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${ui.variable} ${cond.variable} ${poster.variable}`} suppressHydrationWarning>
      <body>
        <InkFilters />
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          <Toaster position="bottom-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}

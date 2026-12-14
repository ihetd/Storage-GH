import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Offline } from "@/components/offline";

// Thmanyah Sans: one family for Arabic and Latin, served from our own domain
// (no Google Fonts request, and it works offline once cached).
const thmanyahSans = localFont({
  variable: "--font-thmanyah-sans",
  display: "swap",
  src: [
    { path: "../fonts/thmanyahsans-Regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/thmanyahsans-Medium.woff2", weight: "500", style: "normal" },
    { path: "../fonts/thmanyahsans-Bold.woff2", weight: "700", style: "normal" },
  ],
});

// Thmanyah Serif Display for page headings (paired with the gold heading colour).
const thmanyahSerif = localFont({
  variable: "--font-thmanyah-serif",
  display: "swap",
  src: [{ path: "../fonts/thmanyahserifdisplay-Bold.woff2", weight: "700", style: "normal" }],
});

export const metadata: Metadata = {
  applicationName: "GymHood Storage",
  title: "GymHood Storage",
  description: "Internal stock management",
  manifest: "/manifest.webmanifest",
  // iOS "Add to Home Screen": fullscreen standalone, title, and status bar.
  appleWebApp: {
    capable: true,
    title: "GymHood",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#080808",
  // Fill the whole screen on notched iPhones when launched from the home screen.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${thmanyahSans.variable} ${thmanyahSerif.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-ink text-cream">
        <Offline />
        {children}
      </body>
    </html>
  );
}

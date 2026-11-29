import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Warwick Attendance Buddy",
  description:
    "Track Warwick lectures with Tabula .ics import, campus geofence verification, and friend and global leaderboards.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "WABuddy",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#09080f",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full bg-[#09080f] text-zinc-100 font-sans selection:bg-violet-500/30">
        {children}
        <Analytics />
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PodBrief - Podcast Summarizer",
  description: "Drop a podcast, get smart notes. Powered by Claude.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}

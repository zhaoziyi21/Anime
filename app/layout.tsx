import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Anime AI · 漫剧制作",
  description: "AI 漫剧制作系统",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}

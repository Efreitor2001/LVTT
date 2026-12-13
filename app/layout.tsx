import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lucifer Virtual Table",
  description: "Виртуальный игровой стол с картами, персонажами, чатом и бросками костей.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body className="antialiased">{children}</body>
    </html>
  );
}

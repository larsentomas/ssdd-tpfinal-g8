import type { Metadata, Viewport } from "next";
import { Red_Hat_Display, Red_Hat_Text } from "next/font/google";
import { AuthProvider } from "@/providers/auth-provider";
import { TopographicBackground } from "@/components/topographic-background";
import "./globals.css";

const display = Red_Hat_Display({ subsets: ["latin"], variable: "--font-red-hat-display" });
const sans = Red_Hat_Text({ subsets: ["latin"], variable: "--font-red-hat-text" });

export const metadata: Metadata = { title: "Huella · Seguimiento de mascotas", description: "Monitoreo y alertas para tu mascota — Grupo 8" };
export const viewport: Viewport = { themeColor: "#f4f1e9", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${display.variable} ${sans.variable}`}>
      <body><TopographicBackground /><AuthProvider>{children}</AuthProvider></body>
    </html>
  );
}

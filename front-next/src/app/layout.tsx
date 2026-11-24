import type { Metadata, Viewport } from "next";
import { Fraunces, Instrument_Sans } from "next/font/google";
import { AuthProvider } from "@/providers/auth-provider";
import "./globals.css";

const display = Fraunces({ subsets: ["latin"], variable: "--font-fraunces" });
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = { title: "Huella · Seguimiento de mascotas", description: "Monitoreo y alertas para tu mascota — Grupo 8" };
export const viewport: Viewport = { themeColor: "#1f5b4a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${display.variable} ${sans.variable}`}>
      <body><AuthProvider>{children}</AuthProvider></body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";
import { ConditionalShell } from "@/components/ConditionalShell";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Óticas Brasil | CRM",
  description: "Sistema de Gestão e Relacionamento com Clientes - Óticas Brasil",
};

// viewport-fit=cover: o cabeçalho e a barra inferior do celular respeitam o notch e a barra de gestos (safe-area).
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", colorScheme: "light" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} h-dvh antialiased`}
    >
      <body className="h-dvh overflow-hidden" suppressHydrationWarning>
        <ToastProvider>
          <ConditionalShell>{children}</ConditionalShell>
        </ToastProvider>
      </body>
    </html>
  );
}
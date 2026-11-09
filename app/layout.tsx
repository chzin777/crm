import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";
import { ConditionalShell } from "@/components/ConditionalShell";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Avodah | CRM",
  description: "CRM e relacionamento com clientes da Avodah Optical",
  icons: { icon: "/brand/icon.png", apple: "/brand/apple-icon.png" },
};

// Aplica o tema salvo antes da primeira pintura, evitando o "piscar" do claro para o escuro.
const THEME_BOOT = `try{var t=localStorage.getItem("avodah-crm-theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${geist.variable} ${geistMono.variable} h-dvh antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="h-dvh overflow-hidden" suppressHydrationWarning>
        <ToastProvider>
          <ConditionalShell>{children}</ConditionalShell>
        </ToastProvider>
      </body>
    </html>
  );
}

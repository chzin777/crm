import type { Metadata } from "next";
import { IntelligenceDashboard } from "@/components/inteligencia/IntelligenceDashboard";

export const metadata: Metadata = { title: "Inteligência comercial · Óticas Brasil" };

/** Raio X da rede: faturamento, motivos, reposição e estoque das lojas (dados do VMSet espelhados no Postgres). */
export default function InteligenciaPage() {
  return <IntelligenceDashboard />;
}

import type { Metadata } from "next";
import { BrandStockPage } from "@/components/produtos/BrandStockPage";

export const metadata: Metadata = { title: "Estoque por marca · Óticas Brasil" };

export default function EstoquePorMarcaPage() {
  return <BrandStockPage />;
}

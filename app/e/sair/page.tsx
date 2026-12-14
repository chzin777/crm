import { Suspense } from "react";
import { UnsubscribeCard } from "@/app/e/sair/unsubscribe-card";

export const metadata = {
  title: "Descadastrar e-mails | Óticas Brasil",
  robots: { index: false, follow: false },
};

/** Página pública do link "Descadastrar" dos e-mails marketing (sem login). */
export default function UnsubscribePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-10">
      <Suspense fallback={null}>
        <UnsubscribeCard />
      </Suspense>
    </main>
  );
}

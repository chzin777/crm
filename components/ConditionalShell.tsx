"use client";
import { usePathname } from "next/navigation";
import { CrmShell } from "@/components/CrmShell";
import { GoalCelebrations } from "@/components/GoalCelebrations";
import { ReleaseNotes } from "@/components/release-notes/ReleaseNotes";
import { SessionGuard } from "@/components/SessionGuard";

const PUBLIC_ROUTES = ["/login", "/primeiro-acesso", "/recuperar-senha", "/redefinir-senha", "/exclusao-de-dados", "/politica-de-privacidade", "/termos-de-servico", "/e"];

export function ConditionalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic = PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(route + "/"));
  if (isPublic) return <>{children}</>;
  return (
    <>
      <SessionGuard />
      <CrmShell>{children}</CrmShell>
      <GoalCelebrations />
      <ReleaseNotes />
    </>
  );
}
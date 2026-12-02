"use client";

import type { ReactNode } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { BookOpen, Cpu } from "lucide-react";

import { AuthGate } from "@/components/auth/auth-gate";
import { Button } from "@/components/ui/button";

import { TopBarShell } from "../../_components/top-bar-shell";

const SECTIONS = [
  { href: "/settings", label: "Language model", icon: Cpu },
  { href: "/settings/sources", label: "Literature sources", icon: BookOpen },
] as const;

/** Moves between the settings pages. */
function SettingsNav() {
  const pathname = usePathname().replace(/\/+$/, "") || "/";
  return (
    <nav aria-label="Settings" className="flex flex-wrap gap-1">
      {SECTIONS.map(({ href, label, icon: Icon }) => {
        const current = pathname === href;
        return (
          <Button key={href} asChild size="sm" variant={current ? "secondary" : "ghost"}>
            <Link prefetch={false} href={href} aria-current={current ? "page" : undefined}>
              <Icon aria-hidden="true" data-icon="inline-start" />
              {label}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}

/** A settings page: the signed-in shell, the settings sections and the page's title. */
export function SettingsShell({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <AuthGate>
      {(user) => (
        <TopBarShell homeUrl="/projects" user={user}>
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <SettingsNav />
            <div className="flex flex-col gap-1">
              <h1 className="font-heading text-2xl">{title}</h1>
              <p className="text-muted-foreground text-sm">{description}</p>
            </div>
            {children}
          </div>
        </TopBarShell>
      )}
    </AuthGate>
  );
}

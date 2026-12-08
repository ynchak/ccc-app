"use client";

import { ThemeSwitcher } from "@/components/theme-select";
import { LogoutButton } from "@/components/auth/logout-button";

/** Нижняя строка сайдбара: тема и выход. */
export function AccountControls({ className }: { className?: string }) {
  return (
    <div
      className={`flex items-center justify-between gap-2 border-t border-hairline pt-3 ${className ?? ""}`}
    >
      <ThemeSwitcher />
      <LogoutButton />
    </div>
  );
}

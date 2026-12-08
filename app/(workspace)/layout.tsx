import { Workspace } from "@/components/workspace";

/**
 * Группировка (/) и категории (/categories) — один экран: лейаут не
 * размонтируется между ними, а режим берётся из адреса.
 */
export default function WorkspaceLayout({
  children,
}: LayoutProps<"/">) {
  return (
    <>
      <Workspace />
      {children}
    </>
  );
}

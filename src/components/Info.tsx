import type { ReactNode } from "react";

/** Rótulo e valor de um dado nos modais de detalhes. */
export function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground">{label}</span>
      <p className="font-medium">{value}</p>
    </div>
  );
}

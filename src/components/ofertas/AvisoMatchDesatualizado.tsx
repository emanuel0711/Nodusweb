import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Oferta } from "@/modules/ofertas/processar-ofertas";
import { matchDesatualizado, nomeDosCodigosAtuais } from "@/modules/ofertas/reprocessar-match";

/** Aviso do modal: o nome mudou e os códigos ainda são do nome anterior. */
export function AvisoMatchDesatualizado({
  oferta,
  reprocessar,
  manterCodigos,
}: {
  oferta: Oferta;
  reprocessar: (alvo: Oferta) => void;
  manterCodigos: (alvo: Oferta) => void;
}) {
  if (!matchDesatualizado(oferta)) return null;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-warn p-3 text-sm text-warn-foreground"
      data-testid="match-desatualizado"
    >
      <span className="min-w-0 flex-1 basis-60 break-words">
        <span className="font-medium">Match desatualizado:</span> os códigos ainda são de “
        {nomeDosCodigosAtuais(oferta)}”.
      </span>
      <span className="flex flex-wrap gap-2 text-foreground">
        <Button type="button" size="sm" variant="outline" onClick={() => manterCodigos(oferta)}>
          Manter códigos
        </Button>
        <Button type="button" size="sm" onClick={() => reprocessar(oferta)}>
          <RefreshCw className="size-4" />
          Reprocessar match
        </Button>
      </span>
    </div>
  );
}

/** Versão da linha da tabela: selo e a ação de reprocessar. */
export function SeloMatchDesatualizado({
  oferta,
  reprocessar,
}: {
  oferta: Oferta;
  reprocessar: (alvo: Oferta) => void;
}) {
  if (!matchDesatualizado(oferta)) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
      <span
        className="rounded-full bg-warn px-2 py-0.5 font-medium text-warn-foreground"
        title={`Os códigos ainda são de "${nomeDosCodigosAtuais(oferta)}".`}
      >
        Match desatualizado
      </span>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          reprocessar(oferta);
        }}
        className="flex items-center gap-1 rounded px-1 py-0.5 font-medium text-primary-text hover:underline"
      >
        <RefreshCw className="size-3" />
        Reprocessar match
      </button>
    </span>
  );
}

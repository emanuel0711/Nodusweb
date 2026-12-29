import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Total e troca de página abaixo de uma tabela. `pagina` começa em 1. */
export function Paginacao({
  total,
  pagina,
  paginas,
  irPara,
  className,
}: {
  total: number;
  pagina: number;
  paginas: number;
  irPara: (pagina: number) => void;
  className?: string;
}) {
  return (
    <div
      className={cn("catalog-pagination mt-4 flex items-center justify-between text-sm", className)}
    >
      <span>{total} produto(s)</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" disabled={pagina === 1} onClick={() => irPara(pagina - 1)}>
          Anterior
        </Button>
        <span>
          Página {pagina} de {paginas}
        </span>
        <Button variant="outline" disabled={pagina >= paginas} onClick={() => irPara(pagina + 1)}>
          Próxima
        </Button>
      </div>
    </div>
  );
}

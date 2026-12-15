import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ROTULO_STATUS,
  textoResumoImportacao,
  type ProgressoImportacao,
  type RelatorioImportacao as Relatorio,
} from "@/modules/catalogo/importacao-lote";

/** Linha de progresso do lote, ao lado do botão de importar. */
export function ProgressoDoLote({
  progresso,
  parar,
}: {
  progresso: ProgressoImportacao | null;
  parar: () => void;
}) {
  if (!progresso) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <span data-testid="progresso-importacao">
        {progresso.etapa === "lendo" ? "Lendo" : "Importando"} {progresso.atual} de{" "}
        {progresso.total}: {progresso.arquivo}
      </span>
      {progresso.etapa === "gravando" ? (
        <Button size="sm" variant="outline" disabled={progresso.parando} onClick={parar}>
          {progresso.parando ? "Parando..." : "Parar após este arquivo"}
        </Button>
      ) : null}
    </div>
  );
}

/** Resultado por arquivo de uma importação com vários arquivos. */
export function RelatorioImportacao({
  relatorio,
  fechar,
}: {
  relatorio: Relatorio | null;
  fechar: () => void;
}) {
  const bloqueadoNaConferencia = Boolean(relatorio?.problemas.length);
  return (
    <Dialog open={Boolean(relatorio)} onOpenChange={(aberto) => (aberto ? null : fechar())}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {bloqueadoNaConferencia ? "Importação não iniciada" : "Resultado da importação"}
          </DialogTitle>
          <DialogDescription>
            {bloqueadoNaConferencia
              ? "Nenhum arquivo foi gravado. Corrija a seleção e importe de novo."
              : relatorio
                ? `${textoResumoImportacao(relatorio.resultados)} Tempo: ${relatorio.segundos}s.`
                : null}
          </DialogDescription>
        </DialogHeader>

        {bloqueadoNaConferencia ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {relatorio!.problemas.map((problema) => (
              <li key={problema}>{problema}</li>
            ))}
          </ul>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Arquivo</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Novos</TableHead>
                  <TableHead className="text-right">Atualizados</TableHead>
                  <TableHead className="text-right">Ignorados</TableHead>
                  <TableHead className="text-right">Linhas com erro</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {relatorio?.resultados.map((item) => (
                  <TableRow key={item.arquivo} data-status={item.status}>
                    <TableCell>
                      <div className="font-medium">{item.arquivo}</div>
                      {item.mensagem ? (
                        <div className="text-xs text-muted-foreground">{item.mensagem}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>{ROTULO_STATUS[item.status]}</TableCell>
                    <TableCell className="text-right">{item.inseridos}</TableCell>
                    <TableCell className="text-right">{item.atualizados}</TableCell>
                    <TableCell className="text-right">{item.ignorados}</TableCell>
                    <TableCell className="text-right">{item.linhasComErro}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogFooter>
          <Button onClick={fechar}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

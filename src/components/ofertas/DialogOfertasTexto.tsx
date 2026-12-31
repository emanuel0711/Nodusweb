import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { carregarTodosProdutos } from "@/modules/catalogo/catalogo";
import { rotulosPendencia } from "@/modules/ofertas/pendencias";
import { AVISOS_PRECO_CLUBE, formatarPreco } from "@/modules/ofertas/precos";
import {
  montarPreviaDoTexto,
  type LinhaDaPrevia,
  type OfertaDaPrevia,
} from "@/modules/ofertas/previa-texto";
import type { Oferta } from "@/modules/ofertas/processar-ofertas";
import { resumirProdutoDaOferta } from "@/modules/ofertas/variantes-vinculadas";

const EXEMPLO =
  "arroz blue ville 5kg parbo 18,99 clube 17,99 lim 6 cpf\ncafé alfa 500g 21,99 clube 19,99";

/**
 * "Digitar ofertas": texto livre, prévia do cruzamento e confirmação. Nada
 * entra na lista antes de "Adicionar"; as linhas que não podem entrar ficam no
 * campo para a pessoa corrigir.
 */
export default function DialogOfertasTexto({
  texto,
  setTexto,
  ofertas,
  adicionar,
  fechar,
}: {
  texto: string;
  setTexto: (texto: string) => void;
  /** Lista atual, para avisar das repetidas. */
  ofertas: readonly Oferta[];
  adicionar: (novas: Oferta[]) => Promise<boolean>;
  fechar: () => void;
}) {
  const [previa, setPrevia] = useState<LinhaDaPrevia[] | null>(null);
  const [lendo, setLendo] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const leitura = useRef<AbortController | null>(null);
  useEffect(() => () => leitura.current?.abort(), []);

  function editar(novo: string) {
    // A prévia vale só para o texto que a gerou.
    leitura.current?.abort();
    setLendo(false);
    setPrevia(null);
    setTexto(novo);
  }

  async function conferir() {
    leitura.current?.abort();
    const controle = new AbortController();
    leitura.current = controle;
    setLendo(true);
    try {
      const catalogo = await carregarTodosProdutos();
      const nova = await montarPreviaDoTexto(texto, catalogo, ofertas, controle.signal);
      if (!controle.signal.aborted) setPrevia(nova);
    } catch {
      if (!controle.signal.aborted)
        toast.error("Não foi possível conferir as ofertas no catálogo. Tente novamente.");
    } finally {
      if (!controle.signal.aborted) setLendo(false);
    }
  }

  const bloqueadas = previa?.filter(({ bloqueio }) => bloqueio !== null) ?? [];
  const prontas = (previa ?? [])
    .filter(({ bloqueio }) => bloqueio === null)
    .flatMap((linha) => linha.ofertas.map(({ oferta }) => oferta));

  async function confirmarPrevia() {
    setAdicionando(true);
    const adicionou = await adicionar(prontas);
    setAdicionando(false);
    if (!adicionou) return;
    setTexto(bloqueadas.map(({ interpretada }) => interpretada.trechoOriginal).join("\n"));
    if (!bloqueadas.length) {
      fechar();
      return;
    }
    setPrevia(bloqueadas);
    // O botão clicado fica desabilitado: o teclado volta para o campo a corrigir.
    campo.current?.focus();
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !adicionando && fechar()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Digitar ofertas</DialogTitle>
          <DialogDescription>
            Uma oferta por linha, com nome, preço normal, preço Clube e limite. Confira a prévia
            antes de adicionar à lista.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="ofertas-texto">Ofertas</Label>
          <textarea
            id="ofertas-texto"
            value={texto}
            onChange={(evento) => editar(evento.target.value)}
            readOnly={adicionando}
            rows={5}
            ref={campo}
            spellCheck={false}
            placeholder={EXEMPLO}
            className="w-full resize-y rounded-xl border border-input bg-muted px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:bg-card md:text-sm"
          />
        </div>

        {previa ? <TabelaDaPrevia previa={previa} /> : null}
        {bloqueadas.length ? (
          <p role="status" className="text-sm text-muted-foreground">
            {bloqueadas.length === 1
              ? "1 linha não entra na lista e continua no campo para você corrigir."
              : `${bloqueadas.length} linhas não entram na lista e continuam no campo para você corrigir.`}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="outline" disabled={adicionando} onClick={fechar}>
            Cancelar
          </Button>
          {previa ? (
            <Button
              disabled={!prontas.length || adicionando}
              onClick={() => void confirmarPrevia()}
            >
              {adicionando ? <Loader2 className="size-4 animate-spin" /> : null}
              {prontas.length === 1 ? "Adicionar 1 oferta" : `Adicionar ${prontas.length} ofertas`}
            </Button>
          ) : (
            <Button disabled={!texto.trim() || lendo} onClick={() => void conferir()}>
              {lendo ? <Loader2 className="size-4 animate-spin" /> : null}
              Conferir ofertas
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabelaDaPrevia({ previa }: { previa: LinhaDaPrevia[] }) {
  return (
    // A última coluna aqui é texto, não ações: não precisa ficar fixa. A altura
    // máxima deixa o botão de adicionar à vista em listas longas.
    <Table
      aria-label="Prévia das ofertas digitadas"
      containerClassName="min-w-0 sm:max-h-[36dvh]"
      className="min-w-[680px] [&_td:last-child]:static [&_td:last-child]:bg-transparent [&_th:last-child]:static"
    >
      <TableHeader>
        <TableRow>
          <TableHead>Oferta</TableHead>
          <TableHead>Preço normal</TableHead>
          <TableHead>Preço Clube</TableHead>
          <TableHead>Limite</TableHead>
          <TableHead>Produto no catálogo</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {previa.flatMap((linha, indice) =>
          linha.ofertas.length ? (
            linha.ofertas.map((item) => (
              <LinhaDaOferta key={item.oferta.id} linha={linha} item={item} />
            ))
          ) : (
            <TableRow key={`nao-lida-${indice}`}>
              <TableCell colSpan={5}>
                <span className="font-medium">{linha.interpretada.trechoOriginal}</span>
                <AvisosDaLinha linha={linha} />
              </TableCell>
            </TableRow>
          ),
        )}
      </TableBody>
    </Table>
  );
}

function LinhaDaOferta({ linha, item }: { linha: LinhaDaPrevia; item: OfertaDaPrevia }) {
  const { oferta, clubeSemDesconto, pendencias } = item;
  return (
    <TableRow>
      <TableCell>
        <span className="font-medium">{oferta.nome}</span>
        <AvisosDaLinha linha={linha} repetidaDe={item.repetidaDe} />
      </TableCell>
      <TableCell>{formatarPreco(oferta.preco)}</TableCell>
      <TableCell>
        {formatarPreco(oferta.precoClube)}
        {clubeSemDesconto ? (
          <span className="block text-xs text-warn-text">
            {AVISOS_PRECO_CLUBE[clubeSemDesconto].curto}
          </span>
        ) : null}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {oferta.limite === null ? "sem limite" : `${oferta.limite} ${oferta.unidade}`}
      </TableCell>
      <TableCell>
        {resumirProdutoDaOferta(oferta)}
        <span className="block text-xs text-muted-foreground">
          {rotulosPendencia(pendencias).join(" · ")}
        </span>
      </TableCell>
    </TableRow>
  );
}

/** Por que a linha não entra ou o que conferir nela, logo abaixo do nome. */
function AvisosDaLinha({
  linha: { interpretada, bloqueio },
  repetidaDe = null,
}: {
  linha: LinhaDaPrevia;
  repetidaDe?: string | null;
}) {
  const conferir = interpretada.motivos.filter((motivo) => motivo !== bloqueio);
  if (repetidaDe !== null) conferir.push(`Repetida: já existe “${repetidaDe}”.`);
  return (
    <>
      {bloqueio !== null ? (
        <span className="mt-1 block text-xs font-medium text-destructive">
          Não entra: {bloqueio}
        </span>
      ) : null}
      {conferir.length ? (
        <span className="mt-1 block text-xs text-warn-text">Conferir: {conferir.join(" ")}</span>
      ) : null}
    </>
  );
}

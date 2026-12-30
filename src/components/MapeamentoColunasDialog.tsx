import { useMemo, useState } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  aplicarMapeamento,
  CAMPOS_OFERTA,
  contarTextosSemPreco,
  erroDoMapeamento,
  sugerirMapeamento,
  type CampoOferta,
  type MapeamentoColunas,
} from "@/modules/planilhas/ingestao";
import type { EscolhaMapeamento, PedidoMapeamento } from "@/modules/ofertas/use-ofertas";

const ROTULOS: Record<CampoOferta, string> = {
  nome: "Nome do produto *",
  precoClube: "Preço Clube *",
  precoNormal: "Preço normal",
  limite: "Limite por cliente",
  ean: "EAN",
  codigoInterno: "Código interno",
  observacao: "Observação (ex.: “exceto …”)",
  textoComPrecos: "Texto com preços (nome e preços na mesma célula)",
};
/** Ordem na tela: obrigatórios primeiro, depois a alternativa a eles. */
const ORDEM: readonly CampoOferta[] = [
  "nome",
  "precoClube",
  "textoComPrecos",
  ...CAMPOS_OFERTA.filter(
    (campo) => campo !== "nome" && campo !== "precoClube" && campo !== "textoComPrecos",
  ),
];
const NENHUMA = "nenhuma";
const LINHAS_DO_CABECALHO = 25;
const LINHAS_DA_PREVIA = 5;

function letraDaColuna(indice: number): string {
  let letra = "";
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26))
    letra = String.fromCharCode(65 + ((n - 1) % 26)) + letra;
  return letra;
}
function resumir(valor: unknown, tamanho = 28): string {
  const texto = String(valor ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return texto.length > tamanho ? `${texto.slice(0, tamanho - 1)}…` : texto;
}

/**
 * Diálogo de mapeamento de colunas. Só abre quando as regras atuais não leem
 * a planilha e a detecção automática não tem confiança suficiente (ou quando
 * o usuário pede para revisar). Planilha no layout padrão nunca passa aqui.
 */
export default function MapeamentoColunasDialog({
  pedido,
  responder,
}: {
  pedido: PedidoMapeamento;
  responder: (escolha: EscolhaMapeamento | null) => void;
}) {
  const { leitura } = pedido;
  const [mapeamento, setMapeamento] = useState<MapeamentoColunas>(pedido.sugestao);
  const [lembrar, setLembrar] = useState(true);
  // "COLUNA 1 | COLUNA 2" criado na leitura é igual em toda planilha sem
  // cabeçalho: um layout lembrado por ele valeria para arquivos diferentes.
  const semCabecalho = mapeamento.indiceCabecalho === leitura.cabecalhoCriado;
  const rotuloDaLinha = (linha: readonly unknown[], indice: number) => {
    if (indice === leitura.cabecalhoCriado) return "A planilha não tem linha de cabeçalho";
    const criadaAntes = leitura.cabecalhoCriado !== undefined && indice > leitura.cabecalhoCriado;
    const celulas = linha.map((c) => String(c ?? "").trim()).filter(Boolean);
    return `Linha ${criadaAntes ? indice : indice + 1}: ${resumir(celulas.join(" | "), 60)}`;
  };
  const cabecalho = leitura.matriz[mapeamento.indiceCabecalho] ?? [];
  const exemplos = useMemo(() => {
    const dados = leitura.matriz
      .slice(mapeamento.indiceCabecalho + 1)
      .filter((linha) => linha.some((c) => String(c ?? "").trim()))
      .slice(0, 3);
    const largura = Math.max(cabecalho.length, ...dados.map((linha) => linha.length));
    return Array.from({ length: largura }, (_, coluna) =>
      dados
        .map((linha) => resumir(linha[coluna], 18))
        .filter(Boolean)
        .slice(0, 2)
        .join(", "),
    );
  }, [leitura, mapeamento.indiceCabecalho, cabecalho.length]);
  const erro = erroDoMapeamento(leitura, mapeamento);
  const previa = useMemo(
    () => (erro ? [] : aplicarMapeamento(leitura, mapeamento, LINHAS_DA_PREVIA)),
    [erro, leitura, mapeamento],
  );
  const textosSemPreco = useMemo(
    () => contarTextosSemPreco(leitura, mapeamento),
    [leitura, mapeamento],
  );

  function trocarCabecalho(valor: string) {
    const indice = Number(valor);
    setMapeamento(sugerirMapeamento(leitura, indice).mapeamento);
  }
  function trocarCampo(campo: CampoOferta, valor: string) {
    setMapeamento((atual) => {
      const colunas = { ...atual.colunas };
      if (valor === NENHUMA) delete colunas[campo];
      else {
        const indice = Number(valor);
        // Uma coluna serve a um campo só: tira de quem a usava antes.
        for (const outro of CAMPOS_OFERTA) if (colunas[outro] === indice) delete colunas[outro];
        colunas[campo] = indice;
      }
      return { ...atual, colunas };
    });
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && responder(null)}>
      <DialogContent className="mapeamento-colunas max-w-2xl">
        <DialogHeader>
          <DialogTitle>Indique as colunas da planilha</DialogTitle>
          <DialogDescription>
            Não reconheci todas as colunas de {pedido.nomeArquivo}. Escolha de onde sai cada
            informação. Nome do produto e preço Clube são obrigatórios, a não ser que venham juntos
            numa célula (“Texto com preços”, ex.: “CAFÉ 500G PROMOÇÃO 21,99 CLUBE 19,99”).
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="mapeamento-cabecalho">Linha do cabeçalho</Label>
            <Select value={String(mapeamento.indiceCabecalho)} onValueChange={trocarCabecalho}>
              <SelectTrigger id="mapeamento-cabecalho">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {leitura.matriz.slice(0, LINHAS_DO_CABECALHO).map((linha, indice) => (
                  <SelectItem key={indice} value={String(indice)}>
                    {rotuloDaLinha(linha, indice)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {ORDEM.map((campo) => (
            <div key={campo} className="grid gap-1.5">
              <Label htmlFor={`mapeamento-${campo}`}>{ROTULOS[campo]}</Label>
              <Select
                value={
                  mapeamento.colunas[campo] === undefined
                    ? NENHUMA
                    : String(mapeamento.colunas[campo])
                }
                onValueChange={(valor) => trocarCampo(campo, valor)}
              >
                <SelectTrigger id={`mapeamento-${campo}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NENHUMA}>Nenhuma coluna</SelectItem>
                  {exemplos.map((exemplo, coluna) => (
                    <SelectItem key={coluna} value={String(coluna)}>
                      {`${letraDaColuna(coluna + (leitura.primeiraColuna ?? 0))}: ${resumir(cabecalho[coluna]) || "(sem nome)"}${
                        exemplo ? ` (ex.: ${exemplo})` : ""
                      }`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>

        {erro ? (
          <p role="alert" className="text-sm text-destructive">
            {erro}
          </p>
        ) : (
          <div className="mapeamento-previa overflow-x-auto">
            {textosSemPreco > 0 && (
              <p role="status" className="mb-1 text-xs text-muted-foreground">
                {textosSemPreco === 1
                  ? "1 linha tem texto com preços fora do formato “PROMOÇÃO 21,99 CLUBE 19,99”: ela entra sem preço Clube, para revisão."
                  : `${textosSemPreco} linhas têm texto com preços fora do formato “PROMOÇÃO 21,99 CLUBE 19,99”: elas entram sem preço Clube, para revisão.`}
              </p>
            )}
            <table className="w-full text-left text-xs">
              <caption className="mb-1 text-left text-muted-foreground">
                Prévia das primeiras linhas
              </caption>
              <thead>
                <tr>
                  <th scope="col">Produto</th>
                  <th scope="col">Preço normal</th>
                  <th scope="col">Preço Clube</th>
                  <th scope="col">Limite</th>
                </tr>
              </thead>
              <tbody>
                {previa.map((linha, indice) => (
                  <tr key={indice}>
                    <td>{resumir(linha["PRODUTO"], 40)}</td>
                    <td>{resumir(linha["OFERTA"], 12)}</td>
                    <td>{resumir(linha["CLUBE"], 12)}</td>
                    <td>{resumir(linha["LIMITE"], 24)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!semCabecalho && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={lembrar}
              onChange={(evento) => setLembrar(evento.target.checked)}
            />
            Lembrar este layout neste navegador
          </label>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => responder(null)}>
            Cancelar
          </Button>
          <Button
            disabled={Boolean(erro)}
            onClick={() => responder({ mapeamento, lembrar: lembrar && !semCabecalho })}
          >
            Processar planilha
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

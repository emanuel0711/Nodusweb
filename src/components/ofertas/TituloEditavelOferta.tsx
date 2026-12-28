import { useState } from "react";
import { Check, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { nomeExibido, TAMANHO_MAXIMO_NOME, type Oferta } from "@/modules/ofertas/processar-ofertas";
import {
  alternarVarianteNoNome,
  comporNomeComVariantes,
  nomeContemVariante,
  variantesVinculadas,
} from "@/modules/ofertas/variantes-vinculadas";

/** Marca o campo do título em edição: o modal usa isto para o Esc não fechá-lo. */
export const ATRIBUTO_CAMPO_TITULO = "data-campo-titulo-oferta";

/**
 * Título do modal de conferência, editável no próprio lugar (lápis ou clique no
 * nome). Com 2+ produtos vinculados, mostra logo abaixo o sabor/aroma de cada
 * um: clicar inclui ou tira a variante do nome em edição. Só muda o
 * `nomeManual` (tabela e arquivo do Clube); códigos e cruzamento não mudam.
 */
export function TituloEditavelOferta({
  oferta,
  descricoes,
  renomear,
}: {
  oferta: Oferta;
  /** Descrição do catálogo por código, já com as buscadas para códigos sem descrição. */
  descricoes: Record<string, string>;
  renomear: (digitado: string) => boolean;
}) {
  const nomeAtual = nomeExibido(oferta);
  /** `null` fora da edição; o texto em edição enquanto o campo está aberto. */
  const [rascunho, setRascunho] = useState<string | null>(null);
  const nomeNaTela = rascunho ?? nomeAtual;
  const variantes = variantesVinculadas({ codigos: oferta.codigos, nomesPorCodigo: descricoes });
  const textos = variantes.map((v) => v.variante);
  const faltando = textos.filter((texto) => !nomeContemVariante(nomeNaTela, texto));

  const salvar = () => {
    if (rascunho === null) return;
    const alterado = rascunho.replace(/\s+/g, " ").trim() !== nomeAtual;
    // Nome vazio: `renomear` avisa e o campo continua aberto para corrigir.
    if (!alterado || renomear(rascunho)) setRascunho(null);
  };

  return (
    <div className="min-w-0">
      {rascunho !== null ? (
        <>
          <DialogTitle className="sr-only">{nomeAtual}</DialogTitle>
          <div className="flex items-center gap-1">
            <input
              autoFocus
              aria-label="Nome da oferta"
              {...{ [ATRIBUTO_CAMPO_TITULO]: "" }}
              value={rascunho}
              maxLength={TAMANHO_MAXIMO_NOME}
              onChange={(e) => setRascunho(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") salvar();
                if (e.key === "Escape") setRascunho(null);
              }}
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-lg font-semibold outline-none focus:border-primary"
            />
            <button
              type="button"
              aria-label="Salvar nome"
              title="Salvar nome (Enter)"
              onClick={salvar}
              className="rounded p-1.5 text-success hover:bg-muted"
            >
              <Check className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Cancelar edição do nome"
              title="Cancelar (Esc)"
              onClick={() => setRascunho(null)}
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <DialogTitle
            className="cursor-text break-words"
            title="Clique para editar o nome"
            onClick={() => setRascunho(nomeAtual)}
          >
            {nomeAtual}
          </DialogTitle>
          <button
            type="button"
            aria-label="Editar nome"
            title="Editar nome"
            onClick={() => setRascunho(nomeAtual)}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </button>
          {oferta.nomeManual ? (
            <button
              type="button"
              title={`Restaurar "${oferta.nome}"`}
              onClick={() => renomear(oferta.nome)}
              className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-3" />
              Nome da planilha
            </button>
          ) : null}
        </div>
      )}

      {variantes.length > 1 ? (
        <div className="my-2 flex flex-wrap items-center gap-1.5 text-xs">
          <ul aria-label="Variantes dos produtos vinculados" className="contents">
            {variantes.map((v) => {
              const noNome = nomeContemVariante(nomeNaTela, v.variante);
              return (
                <li key={v.descricao} className="contents">
                  <button
                    type="button"
                    aria-pressed={noNome}
                    title={`${v.descricao}\nCódigo(s): ${v.codigos.join(", ")}\n${noNome ? "Clique para tirar do nome" : "Clique para incluir no nome"}`}
                    // Não tira o foco do campo do título enquanto edita.
                    onMouseDown={(e) => e.preventDefault()}
                    // Fora da edição, abre o campo já com a variante; nada é salvo até confirmar.
                    onClick={() =>
                      setRascunho(alternarVarianteNoNome(nomeNaTela, v.variante, textos))
                    }
                    className={`flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                      noNome
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {noNome ? <Check className="size-3" /> : <Plus className="size-3" />}
                    {v.variante}
                  </button>
                </li>
              );
            })}
          </ul>
          {faltando.length ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setRascunho(comporNomeComVariantes(nomeNaTela, textos))}
              className="rounded px-1 text-primary-text hover:underline"
            >
              Incluir todas no nome
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

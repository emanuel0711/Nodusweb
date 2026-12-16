import { useState } from "react";
import { Check, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { nomeExibido, TAMANHO_MAXIMO_NOME, type Oferta } from "@/modules/ofertas/processar-ofertas";
import {
  alternarVarianteNoNome,
  comporNomeComVariantes,
  nomeContemVariante,
  variantesVinculadas,
} from "@/modules/ofertas/variantes-vinculadas";

/**
 * Edição do nome exibido no modal de conferência da oferta. Com mais de um
 * produto vinculado, lista o sabor/aroma de cada um para conferir e, se quiser,
 * compor o nome com eles. Só muda o `nomeManual` (tabela e arquivo do Clube):
 * códigos e cruzamento com o catálogo não mudam.
 */
export function EditorNomeOferta({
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
  const [rascunho, setRascunho] = useState(nomeAtual);
  const variantes = variantesVinculadas({ codigos: oferta.codigos, nomesPorCodigo: descricoes });
  const textos = variantes.map((v) => v.variante);
  const faltando = textos.filter((texto) => !nomeContemVariante(rascunho, texto));
  const alterado = rascunho.replace(/\s+/g, " ").trim() !== nomeAtual;
  const salvar = () => {
    if (alterado) renomear(rascunho);
  };

  return (
    <section aria-label="Nome exibido" className="rounded-md border p-3 text-sm">
      <label htmlFor="nome-exibido-oferta" className="text-muted-foreground">
        Nome exibido
      </label>
      <div className="mt-1 flex flex-wrap gap-2">
        <Input
          id="nome-exibido-oferta"
          value={rascunho}
          maxLength={TAMANHO_MAXIMO_NOME}
          onChange={(e) => setRascunho(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") salvar();
          }}
          className="h-9 min-w-0 flex-1 basis-64"
        />
        <Button type="button" size="sm" className="h-9" disabled={!alterado} onClick={salvar}>
          Salvar nome
        </Button>
        {oferta.nomeManual ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9"
            title={`Restaurar "${oferta.nome}"`}
            onClick={() => renomear(oferta.nome)}
          >
            <RotateCcw className="size-3.5" />
            Nome da planilha
          </Button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Muda só o nome na tabela e no arquivo do Clube; os códigos não mudam.
      </p>

      {variantes.length > 1 ? (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-medium">
              Sabores/aromas dos {variantes.length} produtos vinculados
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 shrink-0 text-primary"
              disabled={!faltando.length}
              onClick={() => setRascunho(comporNomeComVariantes(rascunho, textos))}
            >
              Incluir todas no nome
            </Button>
          </div>
          <ul
            aria-label="Variantes dos produtos vinculados"
            className="grid gap-1.5 sm:grid-cols-2"
          >
            {variantes.map((v) => {
              const noNome = nomeContemVariante(rascunho, v.variante);
              return (
                <li key={v.descricao}>
                  <button
                    type="button"
                    aria-pressed={noNome}
                    title={noNome ? "Clique para tirar do nome" : "Clique para incluir no nome"}
                    onClick={() =>
                      setRascunho(alternarVarianteNoNome(rascunho, v.variante, textos))
                    }
                    className={`flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left ${
                      noNome ? "border-primary bg-primary/10" : "border-border hover:bg-muted"
                    }`}
                  >
                    {noNome ? (
                      <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
                    ) : (
                      <Plus className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0">
                      <span className="block font-medium">{v.variante}</span>
                      <span className="block text-xs break-words text-muted-foreground">
                        {v.descricao !== v.variante ? `${v.descricao} · ` : ""}
                        {v.codigos.join(", ")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

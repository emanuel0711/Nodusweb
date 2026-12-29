import { useState } from "react";
import { BookImage } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  podeUsarNoCatalogo,
  selecaoInicial,
  type AlvoCatalogo,
} from "@/modules/ofertas/imagem-no-catalogo";
import { useImagemNoCatalogo } from "@/modules/ofertas/use-imagem-no-catalogo";
import { urlImagemSegura } from "@/shared/url-imagem";

interface UsarNoCatalogoProps {
  oferta: { codigos: string[]; porQuilo: boolean; imagem: string };
}

/**
 * Grava a imagem da oferta no cadastro do produto, só quando a pessoa pede.
 * Primeiro mostra os produtos (o primeiro vem marcado), depois grava e oferece
 * "Desfazer".
 */
export function UsarNoCatalogo({ oferta }: UsarNoCatalogoProps) {
  const { carregarAlvos, aplicar } = useImagemNoCatalogo();
  const [alvos, setAlvos] = useState<AlvoCatalogo[] | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [desfazer, setDesfazer] = useState<(() => Promise<boolean>) | null>(null);

  if (!urlImagemSegura(oferta.imagem) || !oferta.codigos.length) return null;

  async function abrir() {
    setOcupado(true);
    setAviso(null);
    try {
      const encontrados = await carregarAlvos(oferta);
      if (!podeUsarNoCatalogo(oferta.imagem, encontrados)) {
        setAviso(
          encontrados.length
            ? "Os produtos desta oferta já usam esta imagem."
            : "Nenhum produto do catálogo corresponde aos códigos desta oferta.",
        );
        return;
      }
      setAlvos(encontrados);
      setMarcados(selecaoInicial(encontrados));
    } finally {
      setOcupado(false);
    }
  }

  async function gravar() {
    if (!alvos) return;
    setOcupado(true);
    const escolhidos = alvos.filter((alvo) => marcados.includes(alvo.produtoId));
    const desfazerGravacao = await aplicar(oferta.imagem, escolhidos);
    setOcupado(false);
    if (desfazerGravacao) {
      setAlvos(null);
      setDesfazer(() => desfazerGravacao);
    }
  }

  async function voltar() {
    if (!desfazer) return;
    setOcupado(true);
    const desfez = await desfazer();
    setOcupado(false);
    if (desfez) setDesfazer(null);
  }

  // O aviso com "Desfazer" fica atrás do diálogo aberto: o desfazer também fica aqui.
  if (desfazer) {
    return (
      <div className="grid gap-1 text-xs">
        <p data-mov="surgir" className="text-muted-foreground">
          Imagem gravada no catálogo.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={ocupado}
          onClick={() => void voltar()}
        >
          Desfazer
        </Button>
      </div>
    );
  }

  if (!alvos) {
    return (
      <div className="grid gap-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={ocupado}
          onClick={() => void abrir()}
        >
          <BookImage className="size-4" /> Usar no catálogo
        </Button>
        {aviso ? (
          <p data-mov="surgir" className="text-xs text-muted-foreground">
            {aviso}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-mov="surgir"
      className="grid gap-2 rounded-md border p-2 text-xs"
      role="group"
      aria-label="Usar no catálogo"
    >
      <p className="font-medium">Gravar esta imagem no cadastro de:</p>
      {alvos.map((alvo) => (
        <label key={alvo.produtoId} className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            className="mt-0.5"
            disabled={alvo.jaUsa || ocupado}
            checked={marcados.includes(alvo.produtoId)}
            onChange={(evento) =>
              setMarcados((atuais) =>
                evento.target.checked
                  ? [...atuais, alvo.produtoId]
                  : atuais.filter((id) => id !== alvo.produtoId),
              )
            }
          />
          <span>
            <span className="block font-medium">{alvo.descricao}</span>
            <span className="text-muted-foreground">
              {alvo.codigo}
              {alvo.jaUsa
                ? " · já usa esta imagem"
                : alvo.imagemAtual
                  ? " · troca a imagem atual"
                  : ""}
            </span>
          </span>
        </label>
      ))}
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={ocupado || !marcados.length}
          onClick={() => void gravar()}
        >
          Gravar no catálogo
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={ocupado}
          onClick={() => setAlvos(null)}
        >
          Cancelar
        </Button>
      </div>
    </div>
  );
}

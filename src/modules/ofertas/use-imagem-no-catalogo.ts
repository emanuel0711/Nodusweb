import { useCallback } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useOperacoesConta } from "@/hooks/use-operacoes-conta";
import type { ClienteOperacao } from "@/integrations/supabase/cliente-operacao";
import { carregarTodosProdutos, invalidarCacheCatalogo } from "@/modules/catalogo/catalogo";
import { urlImagemSegura } from "@/shared/url-imagem";
import {
  alvosNoCatalogo,
  ORIGEM_IMAGEM_OFERTA,
  passosDesfazer,
  type AlvoCatalogo,
  type EstadoAnteriorProduto,
  type PlanoDesfazer,
} from "./imagem-no-catalogo";

async function gravar(
  cliente: ClienteOperacao,
  usuarioId: string,
  produtoId: string,
  url: string,
  agora: string,
): Promise<EstadoAnteriorProduto> {
  const { data: produto, error: erroProduto } = await cliente
    .from("products")
    .select("id, image_url, image_status, image_last_checked_at")
    .eq("id", produtoId)
    .single();
  if (erroProduto) throw erroProduto;

  const { data: existente, error: erroExistente } = await cliente
    .from("image_candidates")
    .select("id, status, reviewed_at")
    .eq("product_id", produtoId)
    .eq("url", url)
    .maybeSingle();
  if (erroExistente) throw erroExistente;

  const { data: pendentes, error: erroPendentes } = await cliente
    .from("image_candidates")
    .update({ status: "rejected", reviewed_at: agora })
    .eq("product_id", produtoId)
    .eq("status", "pending")
    .neq("url", url)
    .select("id");
  if (erroPendentes) throw erroPendentes;

  const { error: erroCandidato } = existente
    ? await cliente
        .from("image_candidates")
        .update({ status: "approved", reviewed_at: agora })
        .eq("id", existente.id)
    : await cliente.from("image_candidates").insert({
        user_id: usuarioId,
        product_id: produtoId,
        url,
        source: ORIGEM_IMAGEM_OFERTA,
        score: 100,
        score_details: [],
        status: "approved",
        reviewed_at: agora,
      });
  if (erroCandidato) throw erroCandidato;

  const { error: erroAtualizacao } = await cliente
    .from("products")
    .update({ image_url: url, image_status: "found", image_last_checked_at: agora })
    .eq("id", produtoId);
  if (erroAtualizacao) throw erroAtualizacao;

  return {
    produtoId,
    imageUrl: produto.image_url,
    imageStatus: produto.image_status,
    imageLastCheckedAt: produto.image_last_checked_at,
    candidatoAnterior: existente
      ? { id: existente.id, status: existente.status, reviewedAt: existente.reviewed_at }
      : null,
    pendentesRejeitados: (pendentes ?? []).map((linha) => linha.id),
  };
}

async function desfazer(cliente: ClienteOperacao, plano: PlanoDesfazer) {
  for (const passo of passosDesfazer(plano)) {
    const { error } =
      passo.tipo === "produto"
        ? await cliente.from("products").update(passo.dados).eq("id", passo.produtoId)
        : passo.tipo === "remover_candidato"
          ? await cliente
              .from("image_candidates")
              .delete()
              .eq("product_id", passo.produtoId)
              .eq("url", passo.url)
          : passo.tipo === "restaurar_candidato"
            ? await cliente
                .from("image_candidates")
                .update({ status: passo.status, reviewed_at: passo.reviewedAt })
                .eq("id", passo.id)
            : await cliente
                .from("image_candidates")
                .update({ status: "pending", reviewed_at: null })
                .in("id", passo.ids);
    if (error) throw error;
  }
}

/** Ação explícita "Usar no catálogo", com desfazer. */
export function useImagemNoCatalogo() {
  const { iniciar, ativa } = useOperacoesConta();
  const queryClient = useQueryClient();

  const atualizarTelas = useCallback(async () => {
    invalidarCacheCatalogo();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["image-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["image-queue"] }),
      queryClient.invalidateQueries({ queryKey: ["image-review"] }),
      queryClient.invalidateQueries({ queryKey: ["image-candidates"] }),
    ]);
  }, [queryClient]);

  const carregarAlvos = useCallback(
    async (oferta: { codigos: string[]; porQuilo: boolean; imagem: string }) =>
      alvosNoCatalogo(oferta, await carregarTodosProdutos()),
    [],
  );

  const desfazerPlano = useCallback(
    async (plano: PlanoDesfazer): Promise<boolean> => {
      try {
        const { cliente } = await iniciar();
        await desfazer(cliente, plano);
        await atualizarTelas();
        toast.success("Imagem do catálogo restaurada.");
        return true;
      } catch (erro) {
        if (ativa()) {
          toast.error(erro instanceof Error ? erro.message : "Não foi possível desfazer.");
        }
        return false;
      }
    },
    [iniciar, ativa, atualizarTelas],
  );

  /**
   * Grava a imagem nos produtos escolhidos. Devolve a função de desfazer
   * (também oferecida no aviso) ou null se nada foi gravado.
   */
  const aplicar = useCallback(
    async (imagem: string, alvos: AlvoCatalogo[]): Promise<(() => Promise<boolean>) | null> => {
      const url = urlImagemSegura(imagem);
      if (!url || !alvos.length) return null;
      try {
        const { cliente, usuarioId } = await iniciar();
        const agora = new Date().toISOString();
        const anteriores: EstadoAnteriorProduto[] = [];
        try {
          for (const alvo of alvos) {
            anteriores.push(await gravar(cliente, usuarioId, alvo.produtoId, url, agora));
          }
        } catch (erro) {
          // Falhou no meio: devolve os produtos já alterados.
          if (anteriores.length) await desfazer(cliente, { url, produtos: anteriores });
          throw erro;
        }
        const plano: PlanoDesfazer = { url, produtos: anteriores };
        let desfeito = false;
        const desfazerUmaVez = async () => {
          if (desfeito) return true;
          desfeito = await desfazerPlano(plano);
          return desfeito;
        };
        await atualizarTelas();
        toast.success(
          alvos.length === 1
            ? "Imagem gravada no catálogo."
            : `Imagem gravada em ${alvos.length} produtos do catálogo.`,
          {
            action: { label: "Desfazer", onClick: () => void desfazerUmaVez() },
            duration: 10_000,
          },
        );
        return desfazerUmaVez;
      } catch (erro) {
        if (!ativa()) return null;
        toast.error(
          erro instanceof Error ? erro.message : "Não foi possível gravar a imagem no catálogo.",
        );
        return null;
      }
    },
    [iniciar, ativa, atualizarTelas, desfazerPlano],
  );

  return { carregarAlvos, aplicar };
}

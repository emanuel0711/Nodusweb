import { useCallback, useEffect, useState } from "react";
import { useOperacoesConta } from "@/hooks/use-operacoes-conta";
import type { EscopoOfertas } from "@/shared/armazenamento-ofertas";
import {
  carregarCarrosseis,
  mesclarCarrosseis,
  rotuloCarrossel,
  salvarCarrossel,
  validarNovoCarrossel,
  type Carrossel,
  type FonteCarrosseis,
} from "./carrosseis";

export type ResultadoAdicionarCarrossel =
  | { ok: true; rotulo: string; somenteLocal: boolean }
  | { ok: false; erros: { codigo?: string; nome?: string; geral?: string } };

/** Lista de carrosséis do modal do Clube e criação de novos. */
export function useCarrosseis(escopo: EscopoOfertas) {
  const { iniciar, ativa } = useOperacoesConta();
  const [carrosseis, setCarrosseis] = useState<Carrossel[]>(() => mesclarCarrosseis());
  const [somenteLocal, setSomenteLocal] = useState(false);

  const fonte = useCallback(async (): Promise<FonteCarrosseis> => {
    const { cliente, usuarioId } = await iniciar();
    return {
      async listar() {
        const { data, error } = await cliente.from("club_carousels").select("code, name");
        return { dados: data, erro: error };
      },
      async inserir(itens) {
        const { error } = await cliente
          .from("club_carousels")
          .insert(itens.map((item) => ({ ...item, user_id: usuarioId })));
        return { erro: error };
      },
    };
  }, [iniciar]);

  const recarregar = useCallback(async () => {
    const carga = await carregarCarrosseis(await fonte(), escopo.local);
    if (!ativa()) return;
    setCarrosseis(carga.carrosseis);
    setSomenteLocal(carga.origem === "local");
  }, [fonte, escopo, ativa]);

  useEffect(() => {
    // Sem rede ou sem sessão, os carrosséis fixos continuam disponíveis.
    void recarregar().catch(() => undefined);
  }, [recarregar]);

  async function adicionar(entrada: {
    codigo: string;
    nome: string;
  }): Promise<ResultadoAdicionarCarrossel> {
    const validacao = validarNovoCarrossel(entrada, carrosseis);
    if (!validacao.ok) return validacao;
    const novo = validacao.carrossel;
    let resultado;
    try {
      resultado = await salvarCarrossel(await fonte(), escopo.local, novo);
    } catch (erro) {
      return {
        ok: false,
        erros: { geral: erro instanceof Error ? erro.message : "Não foi possível salvar." },
      };
    }
    if (resultado.status === "erro") return { ok: false, erros: { geral: resultado.mensagem } };
    if (resultado.status === "duplicado") {
      await recarregar().catch(() => undefined);
      return {
        ok: false,
        erros: { codigo: `O código ${novo.codigo} já foi cadastrado em outro acesso.` },
      };
    }
    const local = resultado.status === "local";
    if (ativa()) {
      setCarrosseis((atuais) => mesclarCarrosseis(atuais, [novo]));
      if (local) setSomenteLocal(true);
    }
    return { ok: true, rotulo: rotuloCarrossel(novo), somenteLocal: local };
  }

  return { carrosseis, carrosseisSomenteLocal: somenteLocal, adicionarCarrossel: adicionar };
}

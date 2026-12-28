import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { EscopoOfertas } from "@/shared/armazenamento-ofertas";
import {
  decidirRascunho,
  enviarRascunhoParaConta,
  gravarEstadoRascunhoConta,
  lerEstadoRascunhoConta,
  lerRascunhoDaConta,
  temMudancaDaPessoa,
  type EstadoRascunhoConta,
  textoCanonico,
  type RascunhoConta,
} from "./conta-ofertas";

/** Forma comparável do rascunho (null: sem rascunho). */
function canonico(texto: string | null): string | null {
  if (texto === null) return null;
  try {
    return textoCanonico(JSON.parse(texto));
  } catch {
    return texto;
  }
}

const ESPERA_ENVIO_MS = 2_000;
const ESPERA_APOS_FALHA_MS = 30_000;

export interface ConflitoRascunho {
  /** Versão salva na conta (null: foi apagada em outro computador). */
  conta: RascunhoConta | null;
}

/**
 * Mantém o rascunho da tela igual ao da conta. A tela abre com a cópia local
 * e, em seguida, confere a conta: versão mais nova sem mudança local é
 * carregada; mudança local sem mudança na conta é enviada; se as duas
 * mudaram, a pessoa escolhe (decisão do emanuel, 14/12/2026).
 */
export function useRascunhoConta({
  escopo,
  textoInicial,
  adotar,
}: {
  escopo: EscopoOfertas;
  /** Rascunho local na montagem, como texto (null: nenhum). */
  textoInicial: string | null;
  /** Troca o rascunho da tela pelo da conta (`null`: tela vazia). */
  adotar: (payload: unknown | null) => void;
}) {
  const estado = useRef<EstadoRascunhoConta>(lerEstadoRascunhoConta(escopo, textoInicial !== null));
  const texto = useRef<string | null>(textoInicial);
  const ultimoSincronizado = useRef<string | null | undefined>(undefined);
  const pronto = useRef(false);
  const mudouAntesDePronto = useRef(false);
  const emEnvio = useRef(false);
  /** A tela saiu: uma resposta atrasada da conta não pode mais ser aplicada. */
  const fechado = useRef(false);
  const versao = useRef(0);
  const temporizador = useRef<number | null>(null);
  const avisouTamanho = useRef(false);
  const adotarAtual = useRef(adotar);
  adotarAtual.current = adotar;
  const [conflito, definirConflito] = useState<ConflitoRascunho | null>(null);
  const conflitoAtual = useRef<ConflitoRascunho | null>(null);

  function abrirConflito(valor: ConflitoRascunho | null) {
    conflitoAtual.current = valor;
    definirConflito(valor);
  }

  function salvarEstado(novo: EstadoRascunhoConta) {
    estado.current = novo;
    gravarEstadoRascunhoConta(escopo, novo);
  }

  function agendar(espera = ESPERA_ENVIO_MS) {
    if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => {
      temporizador.current = null;
      void enviar();
    }, espera);
  }

  function usarConta(conta: RascunhoConta | null) {
    ultimoSincronizado.current = conta ? textoCanonico(conta.payload) : null;
    salvarEstado({ revisao: conta?.revisao ?? null, pendente: false });
    adotarAtual.current(conta?.payload ?? null);
  }

  async function enviar() {
    if (!pronto.current || conflitoAtual.current || emEnvio.current) return;
    if (!estado.current.pendente) return;
    emEnvio.current = true;
    const versaoEnviada = versao.current;
    const textoEnviado = texto.current;
    let espera: number | null = null;
    try {
      const resultado = await enviarRascunhoParaConta(escopo, textoEnviado, estado.current.revisao);
      if (resultado.status === "ok") {
        ultimoSincronizado.current = canonico(textoEnviado);
        salvarEstado({ revisao: resultado.revisao, pendente: versao.current !== versaoEnviada });
      } else if (resultado.status === "conflito") {
        // Com a tela fechada, a mudança segue pendente e a próxima abertura pergunta.
        if (fechado.current) return;
        const conta = await lerRascunhoDaConta(escopo);
        if (fechado.current) return;
        abrirConflito({ conta });
      } else if (!avisouTamanho.current) {
        avisouTamanho.current = true;
        toast.warning("O rascunho ficou grande demais para salvar na conta.", {
          description: "Ele continua salvo neste navegador. Exporte a planilha quando terminar.",
          duration: 15_000,
        });
      }
    } catch {
      // Sem internet ou sessão expirada: a mudança fica pendente.
      espera = ESPERA_APOS_FALHA_MS;
    } finally {
      emEnvio.current = false;
    }
    // Depois de fechar, só segue se a gravação de saída chegou durante este envio.
    if (fechado.current && versao.current === versaoEnviada) return;
    if (estado.current.pendente && !conflitoAtual.current)
      agendar(
        espera ?? (versao.current !== versaoEnviada ? ESPERA_ENVIO_MS : ESPERA_APOS_FALHA_MS),
      );
  }

  /** O rascunho local mudou (texto novo, ou `null` quando a planilha saiu). */
  function mudou(novo: string | null) {
    texto.current = novo;
    if (canonico(novo) === ultimoSincronizado.current) return;
    versao.current += 1;
    if (!pronto.current) {
      mudouAntesDePronto.current = true;
      // Guardado já: se a tela fechar antes da resposta, a próxima abertura
      // não troca esta mudança pela versão da conta sem perguntar.
      if (!estado.current.pendente && temMudancaDaPessoa(textoInicial, novo))
        salvarEstado({ ...estado.current, pendente: true });
      return;
    }
    if (!estado.current.pendente) salvarEstado({ ...estado.current, pendente: true });
    agendar();
  }

  async function conferirConta(naMontagem: boolean) {
    const conta = await lerRascunhoDaConta(escopo);
    // Adotar aqui marcaria a versão da conta como carregada sem mostrá-la, e a
    // próxima edição a sobrescreveria.
    if (fechado.current) return;
    const decisao = decidirRascunho({
      temLocal: texto.current !== null,
      estado: estado.current,
      conta,
    });
    pronto.current = true;
    if (decisao === "usar-conta" || decisao === "limpar-local") usarConta(conta);
    else if (decisao === "conflito") abrirConflito({ conta });
    else if (decisao === "enviar-local") agendar(0);
    else if (decisao === "nada") {
      // A conta tem exatamente o rascunho com que esta tela abriu.
      ultimoSincronizado.current = canonico(naMontagem ? textoInicial : texto.current);
      if (naMontagem && mudouAntesDePronto.current) mudou(texto.current);
    }
  }

  useEffect(() => {
    fechado.current = false;
    void conferirConta(true).catch(() => {
      // Sem conexão na abertura: segue com a cópia local e tenta enviar depois.
      if (fechado.current) return;
      pronto.current = true;
      if (estado.current.pendente || mudouAntesDePronto.current) agendar(ESPERA_APOS_FALHA_MS);
    });
    // Voltar para a aba confere se outro computador salvou algo novo.
    const aoVoltar = () => {
      if (document.visibilityState !== "visible") return;
      if (!pronto.current || estado.current.pendente || emEnvio.current) return;
      if (conflitoAtual.current) return;
      void conferirConta(false).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      fechado.current = true;
      document.removeEventListener("visibilitychange", aoVoltar);
      if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    };
    // A conferência é da montagem (uma por usuário).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escopo]);

  return {
    mudou,
    conflito,
    /** Conflito: carrega a versão da conta e descarta a desta tela. */
    usarVersaoDaConta() {
      const atual = conflitoAtual.current;
      if (!atual) return;
      abrirConflito(null);
      usarConta(atual.conta);
    },
    /** Conflito: mantém a versão desta tela e a grava na conta. */
    manterVersaoDaTela() {
      const atual = conflitoAtual.current;
      if (!atual) return;
      abrirConflito(null);
      salvarEstado({ revisao: atual.conta?.revisao ?? null, pendente: true });
      agendar(0);
    },
  };
}

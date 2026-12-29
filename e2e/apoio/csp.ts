import { expect, type Page } from "@playwright/test";

/** Relato da CSP. `bloqueado` pode ser um endereço, "inline", "eval" ou "data", e não só uma URL. */
export interface ViolacaoCsp {
  disposicao: string;
  diretiva: string;
  bloqueado: string;
  origem: string;
  amostra: string;
}

export interface ColetorCsp {
  violacoes: ViolacaoCsp[];
  /** Mensagens do console que falam da CSP: pegam o que não gera evento na página. */
  console: string[];
  /** Falhas de hidratação do React, do console ou lançadas na página. */
  hidratacao: string[];
  /** Confere que nada foi relatado até aqui. */
  conferirLimpo: () => Promise<void>;
}

/** Texto do React em desenvolvimento e códigos da mesma família no pacote de produção. */
const FALHA_DE_HIDRATACAO = /hydrat|Minified React error #(418|419|421|422|423|425)\b/i;

/** Passa a ouvir antes de qualquer script da página. Chamar antes do primeiro `goto`. */
export async function coletarCsp(page: Page): Promise<ColetorCsp> {
  const violacoes: ViolacaoCsp[] = [];
  const mensagens: string[] = [];
  const hidratacao: string[] = [];

  page.on("console", (mensagem) => {
    const texto = mensagem.text();
    if (/content[- ]security[- ]policy/i.test(texto)) mensagens.push(texto);
    if (FALHA_DE_HIDRATACAO.test(texto)) hidratacao.push(texto);
  });
  page.on("pageerror", (erro) => {
    if (FALHA_DE_HIDRATACAO.test(erro.message)) hidratacao.push(erro.message);
  });
  await page.exposeFunction("relatarViolacaoCsp", (violacao: ViolacaoCsp) =>
    violacoes.push(violacao),
  );
  await page.addInitScript(() => {
    const { relatarViolacaoCsp } = window as unknown as {
      relatarViolacaoCsp: (violacao: ViolacaoCsp) => void;
    };
    document.addEventListener("securitypolicyviolation", (evento) =>
      relatarViolacaoCsp({
        disposicao: evento.disposition,
        diretiva: evento.effectiveDirective,
        bloqueado: evento.blockedURI,
        origem: `${evento.sourceFile}:${evento.lineNumber}`,
        amostra: evento.sample,
      }),
    );
  });

  return {
    violacoes,
    console: mensagens,
    hidratacao,
    conferirLimpo: async () => {
      // Os relatos chegam em tarefas próprias do navegador: espera as que já estão na fila.
      await page.evaluate(() => new Promise((resolver) => setTimeout(resolver, 50)));
      expect({ violacoes, console: mensagens, hidratacao }).toEqual({
        violacoes: [],
        console: [],
        hidratacao: [],
      });
    },
  };
}

import { lookup as resolverDoSistema, type LookupAddress, type LookupOptions } from "node:dns";
import { request as requisitarHttp, type IncomingMessage } from "node:http";
import { request as requisitarHttps } from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline, Readable } from "node:stream";
import { constants, createBrotliDecompress, createGunzip } from "node:zlib";
import { enderecoIpPublico } from "@/shared/url-externa";
import { DestinoRecusadoError } from "./download-limitado";

/**
 * Busca HTTP com o DNS conferido no momento da conexão (SSRF e DNS rebinding).
 *
 * Um nome público pode apontar para um IP interno (`127.0.0.1.nip.io`) ou
 * trocar de IP entre a conferência e a conexão. Por isso a checagem fica no
 * `lookup` do próprio socket: o IP conferido é exatamente o IP conectado.
 *
 * Usa `node:http`/`node:https` porque o `fetch` do Node não aceita um `lookup`
 * próprio sem instalar o pacote `undici`.
 */

/** Consulta DNS que devolve todos os endereços do nome. */
export type ResolverNome = (
  nome: string,
  opcoes: LookupOptions & { all: true },
  retorno: (erro: NodeJS.ErrnoException | null, enderecos: LookupAddress[]) => void,
) => void;

/** `lookup` de socket que falha se qualquer endereço do nome não for público. */
export function criarLookupPublico(resolver: ResolverNome): LookupFunction {
  return (nome, opcoes, retorno) => {
    resolver(nome, { ...opcoes, all: true }, (erro, enderecos) => {
      if (erro) return retorno(erro, "");
      const [primeiro] = enderecos;
      // Um único endereço interno basta para recusar: o socket pode tentar todos.
      if (!primeiro || !enderecos.every(({ address }) => enderecoIpPublico(address))) {
        return retorno(new DestinoRecusadoError(), "");
      }
      if (opcoes.all) return retorno(null, enderecos);
      retorno(null, primeiro.address, primeiro.family);
    });
  };
}

const STATUS_SEM_CORPO = new Set([204, 205, 304]);

/** Os mesmos cabeçalhos que o `fetch` do Node envia quando não informados. */
function prepararCabecalhos(informados: HeadersInit | undefined): Record<string, string> {
  const cabecalhos = new Headers(informados);
  const padroes = {
    accept: "*/*",
    "accept-language": "*",
    "sec-fetch-mode": "cors",
    "user-agent": "node",
    // Um trecho (Range) de conteúdo comprimido não pode ser descomprimido sozinho.
    "accept-encoding": cabecalhos.has("range") ? "identity" : "gzip, br",
  };
  for (const [nome, valor] of Object.entries(padroes)) {
    if (!cabecalhos.has(nome)) cabecalhos.set(nome, valor);
  }
  return Object.fromEntries(cabecalhos);
}

function descomprimir(mensagem: IncomingMessage): Readable {
  const codificacao = mensagem.headers["content-encoding"]?.trim().toLowerCase();
  if (!codificacao || codificacao === "identity") return mensagem;
  // Erros chegam a quem lê o corpo; pipeline só garante que os dois lados fechem.
  const aoTerminar = () => {};
  if (codificacao === "gzip" || codificacao === "x-gzip") {
    // SYNC_FLUSH aceita gzip sem o rodapé, como os navegadores e o fetch fazem.
    const opcoes = { flush: constants.Z_SYNC_FLUSH, finishFlush: constants.Z_SYNC_FLUSH };
    return pipeline(mensagem, createGunzip(opcoes), aoTerminar);
  }
  if (codificacao === "br") return pipeline(mensagem, createBrotliDecompress(), aoTerminar);
  throw new Error(`Compressão não suportada: ${codificacao}`);
}

function converterResposta(mensagem: IncomingMessage): Response {
  const status = mensagem.statusCode ?? 0;
  const cabecalhos = new Headers();
  for (let i = 0; i < mensagem.rawHeaders.length; i += 2) {
    cabecalhos.append(mensagem.rawHeaders[i]!, mensagem.rawHeaders[i + 1]!);
  }
  const semCorpo = STATUS_SEM_CORPO.has(status);
  if (semCorpo) mensagem.resume();
  const corpo = semCorpo ? null : (Readable.toWeb(descomprimir(mensagem)) as ReadableStream);
  return new Response(corpo, {
    status,
    statusText: mensagem.statusMessage ?? "",
    headers: cabecalhos,
  });
}

/**
 * Cria a função de busca. Só faz GET e nunca segue redirecionamento: quem chama
 * confere cada destino. IP literal na URL não passa por DNS, então precisa ser
 * recusado antes por `urlExternaPermitida`.
 */
export function criarBuscaSegura(resolver: ResolverNome = resolverDoSistema) {
  const lookup = criarLookupPublico(resolver);
  return async (endereco: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(endereco);
    const requisitar = url.protocol === "https:" ? requisitarHttps : requisitarHttp;
    const mensagem = await new Promise<IncomingMessage>((resolve, reject) => {
      const requisicao = requisitar(url, {
        lookup,
        headers: prepararCabecalhos(init.headers),
        // Sem reaproveitar conexões: cada requisição confere o DNS de novo.
        agent: false,
        ...(init.signal ? { signal: init.signal } : {}),
      });
      requisicao.on("response", resolve);
      requisicao.on("error", reject);
      requisicao.end();
    });
    try {
      return converterResposta(mensagem);
    } catch (erro) {
      mensagem.destroy();
      throw erro;
    }
  };
}

export const buscarComDnsConferido = criarBuscaSegura();

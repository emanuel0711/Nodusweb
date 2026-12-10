import { normalizarTexto } from "@/shared/texto";
export type LinhaPlanilha = Record<string, unknown>;
const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";
export function valorDaColuna(linha: LinhaPlanilha, indice: number): unknown {
  const valoresAtivos = (linha as { __valoresAtivos?: unknown[] }).__valoresAtivos;
  return valoresAtivos ? (valoresAtivos[indice] ?? "") : (Object.values(linha)[indice] ?? "");
}

// Os mesmos cabeçalhos e nomes de campo se repetem em todas as linhas:
// normaliza cada texto uma vez só, em vez de uma vez por linha e por busca.
const cabecalhosNormalizados = new Map<string, string>();
function normalizarCabecalho(valor: string): string {
  let normalizado = cabecalhosNormalizados.get(valor);
  if (normalizado === undefined) {
    normalizado = normalizarTexto(valor)
      .replace(/[._\-/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cabecalhosNormalizados.size >= 5_000) cabecalhosNormalizados.clear();
    cabecalhosNormalizados.set(valor, normalizado);
  }
  return normalizado;
}
function valorPareceLimite(valor: unknown): boolean {
  const texto = normalizarTexto(String(valor ?? ""));
  if (!texto || /^[-–—]+$/.test(texto)) return false;
  return (
    /\d/.test(texto) &&
    (/\b(limite|qtd|quantidade|maximo|max|cliente|cpf|und|unidade|fardo|fd|kg)\b/.test(texto) ||
      /^\d+(?:[,.]\d+)?$/.test(texto))
  );
}

/** Procura um campo por nome e, para limites, também reconhece texto livre da linha. */
export function valorDoCampo(linha: LinhaPlanilha, nomesPossiveis: string[]): unknown {
  const campos = Object.entries(linha).map(
    ([chave, valor]) => [normalizarCabecalho(chave), valor] as const,
  );
  for (const nome of nomesPossiveis) {
    const alvo = normalizarCabecalho(nome);
    const exato = campos.find(([chave, valor]) => chave === alvo && temTexto(valor));
    if (exato) return exato[1];
  }
  for (const nome of nomesPossiveis) {
    const alvo = normalizarCabecalho(nome);
    const parcial = campos.find(
      ([chave, valor]) => temTexto(valor) && (chave.includes(alvo) || alvo.includes(chave)),
    );
    if (parcial) return parcial[1];
  }
  const procurandoLimite = nomesPossiveis.some((nome) =>
    normalizarCabecalho(nome).includes("limite"),
  );
  if (!procurandoLimite) return "";

  const porCabecalho = campos.find(
    ([chave, valor]) =>
      temTexto(valor) &&
      /\b(limite|qtd limite|quantidade limite|qtd max|quantidade max|maximo por cliente|max por cliente|cliente|cpf)\b/.test(
        chave,
      ),
  );
  if (porCabecalho && valorPareceLimite(porCabecalho[1])) return porCabecalho[1];

  const porTexto = campos.find(([chave, valor]) => {
    if (/produto|nome|descricao|mercadoria|preco|valor|oferta|clube|ean|codigo/.test(chave))
      return false;
    const texto = normalizarTexto(String(valor ?? ""));
    return (
      /\b(limite|limite de|por cpf|por cliente|fardo|fardos|kg|und|unidade)\b/.test(texto) &&
      /\d/.test(texto)
    );
  });
  if (porTexto) return porTexto[1];

  const numerico = campos.find(([chave, valor]) => {
    if (!valorPareceLimite(valor)) return false;
    if (
      /preco|preço|valor|oferta|clube|promocional|ean|codigo|cod|produto|nome|descricao|descrição/.test(
        chave,
      )
    )
      return false;
    return /^\d+(?:[,.]\d+)?$/.test(normalizarTexto(String(valor)));
  });
  return numerico?.[1] ?? "";
}

export function categoriaPeloNomeDoArquivo(nomeArquivo: string): string {
  return (
    nomeArquivo
      .replace(/\.[^.]+$/, "")
      // Navegadores acrescentam estes sufixos ao baixar novamente um arquivo.
      // Eles não representam uma nova categoria do catálogo.
      .replace(/\s*\(\d+\)\s*$/, "")
      .replace(/\s*[-_]\s*(?:c[oó]pia|copy)\s*$/i, "")
      .trim()
      .slice(0, 120) || "Sem categoria"
  );
}

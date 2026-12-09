/**
 * Carrosséis do Clube: os fixos (sempre disponíveis) e os criados pelo
 * usuário no modal "Configurar arquivo do Clube".
 *
 * Os personalizados ficam na tabela `public.club_carousels` (RLS por usuário
 * + política restritiva da conta única). Enquanto a migração não estiver
 * aplicada, o carrossel novo fica numa cópia do navegador (por usuário) e é
 * enviado ao banco na próxima carga que encontrar a tabela.
 */
import { normalizarTexto } from "@/shared/texto";

export interface Carrossel {
  /** Código numérico do Clube, sem zeros à esquerda. */
  codigo: string;
  nome: string;
  personalizado?: boolean;
}

export const CARROSSEIS_PADRAO: readonly Carrossel[] = [
  { codigo: "6431", nome: "Promoções" },
  { codigo: "6432", nome: "Pra Você" },
  { codigo: "13533", nome: "Hortifruti" },
  { codigo: "14036", nome: "TERÇA DAS BEBIDAS" },
  { codigo: "13715", nome: "SUPER SABADO" },
  { codigo: "6433", nome: "Especial" },
  { codigo: "6434", nome: "Cashback" },
];

export const TAMANHO_MAXIMO_NOME_CARROSSEL = 60;
/** Chave na cópia local (o escopo do usuário prefixa o id da conta). */
export const CHAVE_CARROSSEIS_LOCAIS = "nodus:carrosseis-pendentes";

/** Rótulo usado no select, no rascunho e na coluna "Carrossel" da planilha. */
export function rotuloCarrossel(carrossel: Pick<Carrossel, "codigo" | "nome">): string {
  return `${carrossel.codigo} - ${carrossel.nome}`;
}

export type ResultadoValidacaoCarrossel =
  { ok: true; carrossel: Carrossel } | { ok: false; erros: { codigo?: string; nome?: string } };

export function validarNovoCarrossel(
  entrada: { codigo: string; nome: string },
  existentes: readonly Carrossel[],
): ResultadoValidacaoCarrossel {
  const erros: { codigo?: string; nome?: string } = {};
  const codigoBruto = (entrada.codigo ?? "").trim();
  const nome = (entrada.nome ?? "")
    .replace(/\p{Cc}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  // Zeros à esquerda saem para "06431" e "6431" serem o mesmo carrossel.
  const codigo = /^\d+$/.test(codigoBruto) ? codigoBruto.replace(/^0+(?=\d)/, "") : codigoBruto;

  if (!codigoBruto) erros.codigo = "Informe o código do carrossel.";
  else if (!/^[1-9]\d{0,8}$/.test(codigo))
    erros.codigo = "Use só números (de 1 a 9 dígitos), como no Clube.";
  else {
    const igual = existentes.find((c) => c.codigo === codigo);
    if (igual) erros.codigo = `Já existe o carrossel ${rotuloCarrossel(igual)}.`;
  }

  if (!nome) erros.nome = "Informe o nome do carrossel.";
  else if (nome.length < 2 || nome.length > TAMANHO_MAXIMO_NOME_CARROSSEL)
    erros.nome = `O nome precisa ter de 2 a ${TAMANHO_MAXIMO_NOME_CARROSSEL} caracteres.`;
  else {
    const chave = normalizarTexto(nome);
    const igual = existentes.find((c) => normalizarTexto(c.nome) === chave);
    if (igual) erros.nome = `Já existe o carrossel ${rotuloCarrossel(igual)}.`;
  }

  return erros.codigo || erros.nome
    ? { ok: false, erros }
    : { ok: true, carrossel: { codigo, nome } };
}

/** Fixos primeiro, na ordem de sempre; depois os personalizados por nome. */
export function mesclarCarrosseis(...listas: readonly (readonly Carrossel[])[]): Carrossel[] {
  const fixos = new Set(CARROSSEIS_PADRAO.map((c) => c.codigo));
  const extras = new Map<string, Carrossel>();
  for (const lista of listas)
    for (const c of lista)
      if (!fixos.has(c.codigo) && !extras.has(c.codigo))
        extras.set(c.codigo, { codigo: c.codigo, nome: c.nome, personalizado: true });
  return [
    ...CARROSSEIS_PADRAO.map((c) => ({ ...c })),
    ...[...extras.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  ];
}

// ---------------------------------------------------------------------------
// Persistência
// ---------------------------------------------------------------------------

export interface ErroBanco {
  code?: string | null;
  message?: string | null;
}

/** Acesso mínimo ao banco, para o hook usar o Supabase e os testes um falso. */
export interface FonteCarrosseis {
  listar(): Promise<{ dados: { code: string; name: string }[] | null; erro: ErroBanco | null }>;
  inserir(itens: { code: string; name: string }[]): Promise<{ erro: ErroBanco | null }>;
}

export interface ArmazenamentoLocal {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
  removeItem(chave: string): void;
}

/** A tabela ainda não existe (migração não aplicada no Supabase). */
export function tabelaCarrosseisAusente(erro: ErroBanco | null | undefined): boolean {
  return erro?.code === "PGRST205" || erro?.code === "42P01";
}

function lerLocais(local: ArmazenamentoLocal): Carrossel[] {
  try {
    const salvo = JSON.parse(local.getItem(CHAVE_CARROSSEIS_LOCAIS) ?? "[]") as unknown;
    if (!Array.isArray(salvo)) return [];
    return salvo.flatMap((item: unknown) => {
      const c = item as Partial<Carrossel> | null;
      return c && typeof c.codigo === "string" && typeof c.nome === "string"
        ? [{ codigo: c.codigo, nome: c.nome }]
        : [];
    });
  } catch {
    return [];
  }
}

function gravarLocais(local: ArmazenamentoLocal, itens: Carrossel[]) {
  if (itens.length)
    local.setItem(
      CHAVE_CARROSSEIS_LOCAIS,
      JSON.stringify(itens.map(({ codigo, nome }) => ({ codigo, nome }))),
    );
  else local.removeItem(CHAVE_CARROSSEIS_LOCAIS);
}

export interface CargaCarrosseis {
  carrosseis: Carrossel[];
  /** "local": o banco ainda não tem a tabela; a lista veio do navegador. */
  origem: "servidor" | "local";
}

/**
 * Lista do banco + pendentes do navegador. Pendentes são enviados assim que a
 * tabela existe; um código que já está no banco (outro computador) é ignorado.
 */
export async function carregarCarrosseis(
  fonte: FonteCarrosseis,
  local: ArmazenamentoLocal,
): Promise<CargaCarrosseis> {
  const pendentes = lerLocais(local);
  const { dados, erro } = await fonte.listar();
  if (erro) {
    if (tabelaCarrosseisAusente(erro))
      return { carrosseis: mesclarCarrosseis(pendentes), origem: "local" };
    throw new Error(erro.message || "Não foi possível carregar os carrosséis.");
  }
  const remotos = (dados ?? []).map((l) => ({ codigo: l.code, nome: l.name }));
  const naoEnviados = pendentes.filter((p) => !remotos.some((r) => r.codigo === p.codigo));
  let enviados = pendentes.filter((p) => !naoEnviados.includes(p));
  if (naoEnviados.length) {
    const envio = await fonte.inserir(naoEnviados.map((c) => ({ code: c.codigo, name: c.nome })));
    if (!envio.erro) enviados = pendentes;
  }
  gravarLocais(
    local,
    pendentes.filter((p) => !enviados.includes(p)),
  );
  return { carrosseis: mesclarCarrosseis(remotos, pendentes), origem: "servidor" };
}

export type ResultadoSalvarCarrossel =
  | { status: "servidor" }
  /** Sem a tabela no banco: ficou só neste navegador por enquanto. */
  | { status: "local" }
  /** O código já foi criado (por exemplo, em outro computador). */
  | { status: "duplicado" }
  | { status: "erro"; mensagem: string };

export async function salvarCarrossel(
  fonte: FonteCarrosseis,
  local: ArmazenamentoLocal,
  carrossel: Carrossel,
): Promise<ResultadoSalvarCarrossel> {
  const { erro } = await fonte.inserir([{ code: carrossel.codigo, name: carrossel.nome }]);
  if (!erro) return { status: "servidor" };
  if (erro.code === "23505") return { status: "duplicado" };
  if (tabelaCarrosseisAusente(erro)) {
    const locais = lerLocais(local).filter((c) => c.codigo !== carrossel.codigo);
    gravarLocais(local, [...locais, { codigo: carrossel.codigo, nome: carrossel.nome }]);
    return { status: "local" };
  }
  return {
    status: "erro",
    mensagem: erro.message?.trim() || "Não foi possível salvar o carrossel. Tente novamente.",
  };
}

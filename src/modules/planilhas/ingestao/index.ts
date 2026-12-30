export * from "./tipos";
export {
  aplicarMapeamento,
  contarTextosSemPreco,
  erroDoMapeamento,
  CHAVES_CANONICAS,
} from "./aplicar-mapeamento";
export { prepararMatriz } from "./preparar-matriz";
export { lerPrecosRotulados } from "./precos-rotulados";
export { ehCabecalhoDeSecao, separarCabecalhosDeSecao } from "./secoes";
export {
  detectarLayoutOfertas,
  sugerirMapeamento,
  escolherLinhaDoCabecalho,
  assinaturaDoCabecalho,
} from "./detectar-layout";
export { cabecalhoExpandido, normalizarCabecalhoIngestao, notaDoCabecalho } from "./sinonimos";
export {
  lerPerfisLayout,
  salvarPerfilLayout,
  CHAVE_PERFIS_LAYOUT,
  MAXIMO_PERFIS_LAYOUT,
} from "./perfis-layout";

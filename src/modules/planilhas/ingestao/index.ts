export * from "./tipos";
export {
  aplicarMapeamento,
  contarTextosSemPreco,
  erroDoMapeamento,
  CHAVES_CANONICAS,
} from "./aplicar-mapeamento";
export { lerPrecosRotulados, type PrecosRotulados } from "./precos-rotulados";
export { ehCabecalhoDeSecao, separarCabecalhosDeSecao } from "./secoes";
export {
  detectarLayoutOfertas,
  sugerirMapeamento,
  escolherLinhaDoCabecalho,
  assinaturaDoCabecalho,
  lidoPeloLeitorAtual,
  type LeitorAtual,
} from "./detectar-layout";
export {
  cabecalhoExpandido,
  normalizarCabecalhoIngestao,
  notaDoCabecalho,
  SINONIMOS,
} from "./sinonimos";
export {
  lerPerfisLayout,
  salvarPerfilLayout,
  CHAVE_PERFIS_LAYOUT,
  MAXIMO_PERFIS_LAYOUT,
} from "./perfis-layout";

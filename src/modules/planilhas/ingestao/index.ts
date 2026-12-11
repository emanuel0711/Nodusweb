export * from "./tipos";
export { aplicarMapeamento, erroDoMapeamento, CHAVES_CANONICAS } from "./aplicar-mapeamento";
export {
  detectarLayoutOfertas,
  sugerirMapeamento,
  escolherLinhaDoCabecalho,
  assinaturaDoCabecalho,
  lidoPeloLeitorAtual,
  type LeitorAtual,
} from "./detectar-layout";
export { normalizarCabecalhoIngestao, notaDoCabecalho, SINONIMOS } from "./sinonimos";
export {
  lerPerfisLayout,
  salvarPerfilLayout,
  CHAVE_PERFIS_LAYOUT,
  MAXIMO_PERFIS_LAYOUT,
} from "./perfis-layout";

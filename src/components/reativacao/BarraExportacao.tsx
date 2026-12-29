/**
 * Exportação para o Clube, fixa no rodapé da tela: o total pronto, o motivo
 * do bloqueio (quando há) e o botão ficam sempre à vista enquanto a lista é
 * revisada. Carrossel e período abrem num painel que só aparece quando pedido,
 * para a barra continuar enxuta.
 */
import { useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet } from "lucide-react";
import { CampoDataHora } from "@/components/CampoDataHora";
import { Button } from "@/components/ui/button";
import { SELECT_NATIVO } from "@/components/ui/select-nativo";
import { rotuloCarrossel } from "@/modules/ofertas/carrosseis";
import type { TelaReativacao } from "@/modules/reactivation/use-reativacao";
import { erroPeriodoClube } from "@/shared/data-hora";

export function BarraExportacao({ tela }: { tela: TelaReativacao }) {
  const [gerando, setGerando] = useState(false);
  const geracaoEmCurso = useRef(false);
  // O painel começa aberto enquanto falta carrossel ou período: é o que a
  // exportação vai pedir primeiro.
  const [painelAberto, setPainelAberto] = useState(
    () => !tela.carrossel || !tela.ativarEm || !tela.inativarEm,
  );
  // Aberto já na chegada, o painel aparece parado; só o clique o faz surgir.
  const [alternado, setAlternado] = useState(false);
  const rotulos = tela.carrosseis.map(rotuloCarrossel);
  const opcoes =
    tela.carrossel && !rotulos.includes(tela.carrossel) ? [...rotulos, tela.carrossel] : rotulos;
  const prontos = tela.contagem.pronto;

  /** Um arquivo por vez: o gerador é baixado na hora, e outro clique na espera sairia em dobro. */
  async function gerarArquivo(gerar: () => Promise<unknown>) {
    if (geracaoEmCurso.current) return;
    geracaoEmCurso.current = true;
    setGerando(true);
    try {
      await gerar();
    } finally {
      geracaoEmCurso.current = false;
      setGerando(false);
    }
  }

  return (
    // Com o calendário aberto, a barra passa à frente da navegação móvel (z-index 100),
    // que senão cobriria o "Concluir" em tela baixa.
    <section
      aria-labelledby="exportar-titulo"
      className="sticky bottom-[calc(var(--altura-barra-movel)+0.75rem)] z-10 mt-6 has-[[role=dialog]]:z-101 rounded-2xl border bg-card p-3 shadow-card"
    >
      {/* Em tela baixa só o painel rola: 12rem é a folga para a linha de botões e as margens. */}
      {painelAberto && (
        <div
          data-mov={alternado ? "surgir" : undefined}
          className="grid max-h-[calc(100dvh-var(--altura-barra-movel)-12rem)] gap-4 overflow-y-auto border-b px-1 pb-4 pt-1 md:grid-cols-3"
        >
          <div className="text-sm font-medium">
            <label htmlFor="carrossel-reativacao">Carrossel</label>
            <select
              id="carrossel-reativacao"
              value={tela.carrossel}
              onChange={(e) => tela.setCarrossel(e.target.value)}
              className={`${SELECT_NATIVO} mt-1.5 w-full`}
            >
              <option value="">Selecione um carrossel</option>
              {opcoes.map((opcao) => (
                <option key={opcao} value={opcao}>
                  {opcao}
                </option>
              ))}
            </select>
          </div>
          <CampoDataHora
            rotulo="Ativação automática"
            value={tela.ativarEm}
            onChange={tela.setAtivarEm}
            horaPadrao="00:00"
          />
          <CampoDataHora
            rotulo="Inativar em"
            value={tela.inativarEm}
            onChange={tela.setInativarEm}
            horaPadrao="23:59"
            erro={erroPeriodoClube(tela.ativarEm, tela.inativarEm)}
          />
        </div>
      )}
      <div className={`flex flex-wrap items-center gap-3 px-1 ${painelAberto ? "pt-3" : ""}`}>
        <div className="min-w-0">
          <h2 id="exportar-titulo" className="text-sm font-semibold">
            {prontos} pronto(s) para o Clube
          </h2>
          {tela.bloqueioExportacao ? (
            <p className="text-xs text-muted-foreground" data-testid="reativacao-bloqueio">
              {tela.bloqueioExportacao}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {tela.carrossel} · só os itens prontos vão no arquivo
            </p>
          )}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={painelAberto}
            onClick={() => {
              setAlternado(true);
              setPainelAberto((aberto) => !aberto);
            }}
          >
            Carrossel e período
            <ChevronDown data-mov="girar" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={gerando}
            onClick={() => void gerarArquivo(tela.baixarRelatorio)}
          >
            <FileSpreadsheet /> Relatório
          </Button>
          <Button
            size="sm"
            disabled={Boolean(tela.bloqueioExportacao) || gerando}
            onClick={() => void gerarArquivo(tela.exportar)}
          >
            <Download /> Exportar para o Clube
          </Button>
        </div>
      </div>
    </section>
  );
}

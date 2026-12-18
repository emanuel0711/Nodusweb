import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { DialogRevisaoOferta } from "@/components/ofertas/DialogRevisaoOferta";
import { BarraExportacao } from "@/components/reativacao/BarraExportacao";
import { ListaComparacao } from "@/components/reativacao/ListaComparacao";
import { PainelPlanilhas } from "@/components/reativacao/PainelPlanilhas";
import { useReativacao } from "@/modules/reactivation/use-reativacao";

export const Route = createFileRoute("/_authenticated/reativacao")({
  head: () => ({
    meta: [
      { title: "Reativação sexta e sábado — Nódus" },
      {
        name: "description",
        content: "Volte os itens da sexta e sábado ao preço Clube das campanhas.",
      },
    ],
  }),
  component: PaginaReativacao,
});

function PaginaReativacao() {
  const { user } = Route.useRouteContext();
  return <ReativacaoDoUsuario key={user.id} usuarioId={user.id} />;
}

/**
 * Três blocos, de cima para baixo: as planilhas lado a lado, a comparação
 * item a item e a barra de exportação fixa no rodapé.
 */
function ReativacaoDoUsuario({ usuarioId }: { usuarioId: string }) {
  const tela = useReativacao(usuarioId);
  return (
    <AppShell
      title="Reativação sexta e sábado"
      subtitle="Envie a planilha de sexta e sábado e as campanhas do Clube: cada item volta ao preço Clube da campanha."
    >
      <PainelPlanilhas tela={tela} />
      {tela.itens.length > 0 && (
        <>
          <ListaComparacao tela={tela} />
          <BarraExportacao tela={tela} />
          {tela.podeRevisarCodigos && <DialogRevisaoOferta {...tela.revisao} />}
        </>
      )}
    </AppShell>
  );
}

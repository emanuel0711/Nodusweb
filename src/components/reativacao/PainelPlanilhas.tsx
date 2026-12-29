/**
 * Planilhas da Reativação lado a lado: a de sexta/sábado primeiro e, ao lado,
 * cada planilha de campanha do lote. Cada cartão lista os próprios itens, para
 * comparar os arquivos sem abrir o Excel: na sexta, o status de cada item; na
 * campanha, quais linhas foram usadas por algum item da sexta.
 *
 * Os cartões têm largura fixa e rolam na horizontal, então o painel continua
 * lado a lado com dois ou dez arquivos, no celular ou no monitor largo.
 */
import { useRef, type ReactNode } from "react";
import { FileSpreadsheet, Loader2, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatarPreco } from "@/modules/ofertas/precos";
import { nomeExibido } from "@/modules/ofertas/processar-ofertas";
import type { TelaReativacao } from "@/modules/reactivation/use-reativacao";
import type { ArquivoCampanha, StatusReativacao } from "@/modules/reactivation/tipos";
import { ROTULOS_STATUS } from "@/modules/reactivation/exportar-reativacao";
import { CLASSE_PONTO_STATUS } from "./estilos";

const TIPOS_PLANILHA = ".csv,.xlsx,.xls";

export function PainelPlanilhas({ tela }: { tela: TelaReativacao }) {
  return (
    <section aria-labelledby="planilhas-titulo">
      <h2 id="planilhas-titulo" className="sr-only">
        Planilhas
      </h2>
      <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
        <CartaoSexta tela={tela} />
        {tela.arquivos.map((arquivo) => (
          <CartaoCampanha
            key={arquivo.nomeArquivo}
            arquivo={arquivo}
            usoDoLote={tela.usoDoLote}
            remover={() => tela.removerArquivo(arquivo.nomeArquivo)}
          />
        ))}
        <AdicionarCampanhas tela={tela} />
      </div>
    </section>
  );
}

function Cartao({
  destaque = false,
  testId,
  children,
}: {
  destaque?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <article
      data-testid={testId}
      className={`flex w-72 shrink-0 snap-start flex-col rounded-2xl border bg-card p-4 shadow-card ${
        destaque ? "border-primary/40" : ""
      }`}
    >
      {children}
    </article>
  );
}

/** Botão que abre o seletor de arquivo; o `input` fica escondido e limpo a cada envio. */
function BotaoArquivo({
  rotulo,
  icone,
  carregando,
  multiplo = false,
  testId,
  aoEscolher,
  variante = "outline",
}: {
  rotulo: string;
  icone: ReactNode;
  carregando: boolean;
  multiplo?: boolean;
  testId: string;
  aoEscolher: (arquivos: File[]) => void;
  variante?: "default" | "outline" | "ghost";
}) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={campo}
        type="file"
        accept={TIPOS_PLANILHA}
        multiple={multiplo}
        hidden
        data-testid={testId}
        onChange={(e) => {
          const escolhidos = [...(e.target.files ?? [])];
          e.target.value = "";
          if (escolhidos.length) aoEscolher(escolhidos);
        }}
      />
      <Button
        size="sm"
        variant={variante}
        disabled={carregando}
        onClick={() => campo.current?.click()}
      >
        {carregando ? <Loader2 className="animate-spin" /> : icone}
        {rotulo}
      </Button>
    </>
  );
}

function CartaoSexta({ tela }: { tela: TelaReativacao }) {
  const enviar = (
    rotulo: string,
    variante: "default" | "outline" | "ghost",
    icone: ReactNode = <Upload />,
  ) => (
    <BotaoArquivo
      rotulo={rotulo}
      icone={icone}
      variante={variante}
      carregando={tela.lendoSexta}
      testId="reativacao-sexta-arquivo"
      aoEscolher={([arquivo]) => arquivo && void tela.carregarSexta(arquivo)}
    />
  );
  if (tela.carregandoSexta) return <Cartao destaque>{null}</Cartao>;

  if (!tela.itens.length)
    return (
      <Cartao destaque testId="reativacao-sem-sexta">
        <Rotulo>Sexta e sábado</Rotulo>
        <p className="mt-2 text-sm font-medium">
          {tela.fonteSexta?.tipo === "ofertas"
            ? "A planilha da aba Ofertas não está mais aberta."
            : "Envie a planilha de sexta e sábado."}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Os itens são cruzados com o catálogo aqui mesmo, como na aba Ofertas.
        </p>
        <div className="mt-4 flex flex-col items-start gap-2">
          {enviar("Enviar planilha", "default")}
          {tela.rascunhoDeOfertas && tela.fonteSexta?.tipo !== "ofertas" && (
            <Button size="sm" variant="ghost" onClick={tela.usarPlanilhaDeOfertas}>
              <FileSpreadsheet />
              Usar a da aba Ofertas ({tela.rascunhoDeOfertas.totalItens})
            </Button>
          )}
        </div>
      </Cartao>
    );

  const statusPorItem = new Map(tela.linhas.map((linha) => [linha.item.id, linha.status]));
  return (
    <Cartao destaque testId="reativacao-sexta">
      <Rotulo>
        Sexta e sábado · {tela.fonteSexta?.tipo === "ofertas" ? "aba Ofertas" : "enviada aqui"}
      </Rotulo>
      <CabecalhoArquivo nome={tela.nomeArquivoSexta || "sem nome"} total={tela.itens.length} />
      <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">
        {tela.itens.map((item) => (
          <ItemDaLista
            key={item.id}
            nome={nomeExibido(item)}
            preco={item.precoClube}
            status={statusPorItem.get(item.id)}
          />
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-1">
        {enviar("Trocar", "ghost", <RefreshCw />)}
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          aria-label="Remover planilha de sexta e sábado"
          onClick={tela.removerSexta}
        >
          <Trash2 />
        </Button>
      </div>
    </Cartao>
  );
}

function CartaoCampanha({
  arquivo,
  usoDoLote,
  remover,
}: {
  arquivo: ArquivoCampanha;
  usoDoLote: ReadonlyMap<string, number>;
  remover: () => void;
}) {
  const usados = arquivo.registros.filter((registro) => usoDoLote.has(registro.id)).length;
  return (
    <Cartao testId="reativacao-campanha">
      <div className="flex items-start gap-2">
        <Rotulo>Campanha</Rotulo>
        <Button
          size="sm"
          variant="ghost"
          className="-mr-2 -mt-2 ml-auto h-7 px-2 text-muted-foreground"
          aria-label={`Remover ${arquivo.nomeArquivo}`}
          onClick={remover}
        >
          <Trash2 />
        </Button>
      </div>
      <CabecalhoArquivo nome={arquivo.nomeArquivo} total={arquivo.registros.length} />
      {arquivo.situacao === "nao_lido" ? (
        <p className="mt-3 text-xs text-destructive">{arquivo.motivo}</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            {usados ? `${usados} usado(s) pela sexta` : "Nenhum item da sexta aqui"}
            {arquivo.linhasIgnoradas > 0 && ` · ${arquivo.linhasIgnoradas} linha(s) ignorada(s)`}
          </p>
          <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">
            {arquivo.registros.map((registro) => (
              <ItemDaLista
                key={registro.id}
                nome={registro.descricao.trim()}
                preco={registro.precoClube}
                usado={usoDoLote.has(registro.id)}
              />
            ))}
          </ul>
        </>
      )}
    </Cartao>
  );
}

function AdicionarCampanhas({ tela }: { tela: TelaReativacao }) {
  return (
    <article className="flex w-56 shrink-0 snap-start flex-col items-start justify-center gap-2 rounded-2xl border border-dashed p-4 shadow-card">
      <Rotulo>Campanhas do Clube</Rotulo>
      <p className="text-xs text-muted-foreground">
        CLUBE FRIOS, BEBIDAS, CARNE... Mesmo nome substitui o anterior.
      </p>
      <BotaoArquivo
        rotulo={tela.arquivos.length ? "Adicionar" : "Carregar planilhas"}
        icone={<Plus />}
        multiplo
        carregando={tela.lendoArquivos}
        testId="reativacao-arquivos"
        aoEscolher={(arquivos) => void tela.carregarArquivos(arquivos)}
      />
    </article>
  );
}

function Rotulo({ children }: { children: ReactNode }) {
  return (
    <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </span>
  );
}

function CabecalhoArquivo({ nome, total }: { nome: string; total: number }) {
  return (
    <div className="mt-1 flex items-baseline gap-2">
      <span className="min-w-0 truncate text-sm font-semibold" title={nome}>
        {nome}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{total} itens</span>
    </div>
  );
}

/**
 * Uma linha da lista de um cartão. Na sexta, o ponto mostra o status do item;
 * na campanha, o ponto verde marca a linha usada por algum item da sexta.
 */
function ItemDaLista({
  nome,
  preco,
  status,
  usado,
}: {
  nome: string;
  preco: number | null;
  status?: StatusReativacao | undefined;
  usado?: boolean;
}) {
  const ponto = status ? CLASSE_PONTO_STATUS[status] : usado ? "bg-success" : "bg-border";
  return (
    <li
      className={`flex items-center gap-2 ${usado === false ? "text-muted-foreground" : ""}`}
      title={status ? ROTULOS_STATUS[status] : undefined}
    >
      <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${ponto}`} />
      <span className="min-w-0 flex-1 truncate">{nome}</span>
      <span className="shrink-0 tabular-nums">{formatarPreco(preco)}</span>
    </li>
  );
}

/**
 * Campo de data e hora em pt-BR (DD/MM/AAAA e HH:mm, 24 h) com calendário
 * próprio, no lugar do `datetime-local` nativo (que seguia o idioma do
 * navegador, mostrava AM/PM e abria um popup por cima dos botões do modal).
 *
 * - Digitação rápida com máscara nos dois campos; o valor só é enviado quando
 *   data e hora formam um instante válido.
 * - O calendário é um pop-up flutuante ancorado ao campo: não empurra o
 *   layout do modal nem cria barra de rolagem. Abre embaixo e vira para cima
 *   quando falta espaço, sempre dentro da janela (`posicionarPopup`).
 * - Escape fecha só o calendário (o modal continua aberto); clique fora,
 *   foco fora e "Concluir" também fecham. Clicar ou arrastar a barra de
 *   rolagem de Hora/Min não conta como "fora": o painel tem `tabIndex=-1`
 *   para o navegador não mandar o foco ao conteúdo do modal.
 *
 * O pop-up é `position: fixed` mas continua dentro do conteúdo do modal no
 * DOM, para o foco preso e o "clique fora" do Radix o tratarem como parte do
 * modal. Como o modal usa `transform`, o `fixed` fica relativo a ele, e não à
 * janela; por isso a origem real é medida antes de posicionar.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { posicionarPopup } from "@/shared/posicionar-popup";
import {
  agoraLocal,
  combinarDataHoraBR,
  descreverDataHoraBR,
  DIAS_SEMANA_CURTOS,
  diasNoMes,
  formatarDataBR,
  formatarHoraBR,
  gradeDoMes,
  lerDataBR,
  lerHoraBR,
  mascararDataBR,
  mascararHoraBR,
  montarDataHora,
  NOMES_MESES,
  partesDataHora,
} from "@/shared/data-hora";

const HORAS = Array.from({ length: 24 }, (_, i) => i);
const MINUTOS = Array.from({ length: 12 }, (_, i) => i * 5);
const p2 = (n: number) => String(n).padStart(2, "0");

interface Props {
  rotulo: string;
  value: string;
  onChange: (valor: string) => void;
  /** Hora usada ao escolher só o dia no calendário (ex.: "00:00" ou "23:59"). */
  horaPadrao?: string;
  /** Erro vindo de fora (ex.: período invertido). */
  erro?: string | null;
}

interface Dia {
  ano: number;
  mes: number;
  dia: number;
}

function somarDias(d: Dia, dias: number): Dia {
  let { ano, mes, dia } = d;
  dia += dias;
  while (dia < 1) {
    mes -= 1;
    if (mes < 1) {
      mes = 12;
      ano -= 1;
    }
    dia += diasNoMes(ano, mes);
  }
  while (dia > diasNoMes(ano, mes)) {
    dia -= diasNoMes(ano, mes);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      ano += 1;
    }
  }
  return { ano, mes, dia };
}

function somarMeses(d: Dia, meses: number): Dia {
  const total = d.ano * 12 + (d.mes - 1) + meses;
  const ano = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  return { ano, mes, dia: Math.min(d.dia, diasNoMes(ano, mes)) };
}

const nomeMes = (mes: number) => {
  const nome = NOMES_MESES[mes - 1] ?? "";
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

const mesmoDia = (a: Dia | null, b: Dia | null) =>
  Boolean(a && b && a.ano === b.ano && a.mes === b.mes && a.dia === b.dia);

export function CampoDataHora({ rotulo, value, onChange, horaPadrao = "00:00", erro }: Props) {
  const id = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const grade = useRef<HTMLDivElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const ancora = useRef<HTMLDivElement>(null);
  const [textoData, setTextoData] = useState(() => formatarDataBR(value));
  const [textoHora, setTextoHora] = useState(() => formatarHoraBR(value));
  const [erroDigitacao, setErroDigitacao] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);
  const hoje = partesDataHora(agoraLocal())!;
  const atual = partesDataHora(value);
  const [foco, setFoco] = useState<Dia>(() => atual ?? hoje);

  // Valor trocado por fora (rascunho, "Agora", outro campo): reflete no texto,
  // sem apagar o que o usuário está digitando e ainda não forma uma data.
  useEffect(() => {
    if (combinarDataHoraBR(textoData, textoHora) === value) return;
    if (!value && (textoData || textoHora) && !combinarDataHoraBR(textoData, textoHora)) return;
    setTextoData(formatarDataBR(value));
    setTextoHora(formatarHoraBR(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao valor externo
  }, [value]);

  // Posiciona antes de pintar (sem piscar) e acompanha rolagem e redimensionamento.
  useLayoutEffect(() => {
    if (!aberto) return;
    const posicionar = () => {
      const el = painel.current;
      const alvo = ancora.current;
      if (!el || !alvo) return;
      el.style.left = "0px";
      el.style.top = "0px";
      const origem = el.getBoundingClientRect();
      const r = alvo.getBoundingClientRect();
      const pos = posicionarPopup(
        { topo: r.top, esquerda: r.left, base: r.bottom, direita: r.right },
        { largura: origem.width, altura: origem.height },
        { largura: window.innerWidth, altura: window.innerHeight },
      );
      el.style.left = `${pos.esquerda - origem.left}px`;
      el.style.top = `${pos.topo - origem.top}px`;
      el.dataset["lado"] = pos.lado;
    };
    posicionar();
    let quadro = 0;
    const agendar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(posicionar);
    };
    window.addEventListener("resize", agendar);
    window.addEventListener("scroll", agendar, true);
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener("resize", agendar);
      window.removeEventListener("scroll", agendar, true);
    };
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const fecharComEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Captura na janela, antes do Radix: Escape fecha o calendário, não o modal.
      e.preventDefault();
      e.stopPropagation();
      setAberto(false);
      botao.current?.focus();
    };
    const fecharAoSair = (e: Event) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    };
    window.addEventListener("keydown", fecharComEscape, true);
    document.addEventListener("pointerdown", fecharAoSair, true);
    document.addEventListener("focusin", fecharAoSair, true);
    // Centraliza hora/minuto escolhidos rolando só a própria lista.
    painel.current?.querySelectorAll<HTMLElement>("[data-selecionado='true']").forEach((item) => {
      const lista = item.parentElement;
      if (lista) lista.scrollTop = item.offsetTop - lista.clientHeight / 2 + item.clientHeight / 2;
    });
    // Teclado: o foco vai para o dia escolhido (setas navegam pela grade).
    grade.current
      ?.querySelector<HTMLButtonElement>("[tabindex='0']")
      ?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", fecharComEscape, true);
      document.removeEventListener("pointerdown", fecharAoSair, true);
      document.removeEventListener("focusin", fecharAoSair, true);
    };
  }, [aberto]);

  function emitir(data: string, hora: string) {
    if (!data && !hora) {
      setErroDigitacao(null);
      onChange("");
      return;
    }
    const combinado = combinarDataHoraBR(data, hora);
    if (combinado) {
      setErroDigitacao(null);
      const p = partesDataHora(combinado)!;
      setFoco({ ano: p.ano, mes: p.mes, dia: p.dia });
      onChange(combinado);
    } else if (value) {
      // Texto incompleto não pode deixar o valor antigo valendo em silêncio.
      onChange("");
    }
  }

  function conferirDigitacao() {
    if (!textoData && !textoHora) return setErroDigitacao(null);
    if (!lerDataBR(textoData)) return setErroDigitacao("Data inválida. Use DD/MM/AAAA.");
    if (!lerHoraBR(textoHora)) return setErroDigitacao("Hora inválida. Use HH:mm (00:00 a 23:59).");
    setErroDigitacao(null);
  }

  function escolher(parcial: Partial<Dia & { hora: number; minuto: number }>) {
    const base = atual ?? {
      ...(lerDataBR(textoData) ?? hoje),
      ...(lerHoraBR(textoHora) ?? lerHoraBR(horaPadrao) ?? { hora: 0, minuto: 0 }),
    };
    const novo = montarDataHora({ ...base, ...parcial });
    setTextoData(formatarDataBR(novo));
    setTextoHora(formatarHoraBR(novo));
    emitir(formatarDataBR(novo), formatarHoraBR(novo));
  }

  function moverFoco(novo: Dia) {
    setFoco(novo);
    requestAnimationFrame(() =>
      grade.current?.querySelector<HTMLButtonElement>("[tabindex='0']")?.focus(),
    );
  }

  function teclaNaGrade(e: KeyboardEvent<HTMLDivElement>) {
    const passos: Record<string, () => Dia> = {
      ArrowLeft: () => somarDias(foco, -1),
      ArrowRight: () => somarDias(foco, 1),
      ArrowUp: () => somarDias(foco, -7),
      ArrowDown: () => somarDias(foco, 7),
      PageUp: () => somarMeses(foco, -1),
      PageDown: () => somarMeses(foco, 1),
    };
    const passo = passos[e.key];
    if (!passo) return;
    e.preventDefault();
    moverFoco(passo());
  }

  const mensagemErro = erroDigitacao ?? erro ?? null;
  const resumo = descreverDataHoraBR(value);
  const idPainel = `${id}-calendario`;
  const idAjuda = `${id}-ajuda`;

  return (
    <div ref={raiz} className="block text-sm font-medium">
      <span id={`${id}-rotulo`}>{rotulo}</span>
      <div ref={ancora} className="mt-1.5 flex gap-2">
        <Input
          aria-labelledby={`${id}-rotulo`}
          aria-describedby={idAjuda}
          aria-invalid={Boolean(mensagemErro)}
          className="min-w-0 flex-1 tabular-nums"
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD/MM/AAAA"
          maxLength={10}
          value={textoData}
          onChange={(e) => {
            const texto = mascararDataBR(e.target.value);
            setTextoData(texto);
            emitir(texto, textoHora);
          }}
          onBlur={conferirDigitacao}
        />
        <Input
          aria-label={`Hora de ${rotulo.toLowerCase()} (24 h)`}
          aria-describedby={idAjuda}
          aria-invalid={Boolean(mensagemErro)}
          className="w-[5.5rem] shrink-0 text-center tabular-nums"
          inputMode="numeric"
          autoComplete="off"
          placeholder="HH:mm"
          maxLength={5}
          value={textoHora}
          onChange={(e) => {
            const texto = mascararHoraBR(e.target.value);
            setTextoHora(texto);
            emitir(textoData, texto);
          }}
          onBlur={conferirDigitacao}
        />
        <Button
          ref={botao}
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          aria-label={`${aberto ? "Fechar" : "Abrir"} calendário de ${rotulo.toLowerCase()}`}
          aria-expanded={aberto}
          aria-controls={idPainel}
          onClick={() => {
            if (!aberto) setFoco(atual ?? lerDataBR(textoData) ?? hoje);
            setAberto(!aberto);
          }}
        >
          <CalendarDays className="size-4" />
        </Button>
      </div>

      {aberto && (
        <div
          ref={painel}
          id={idPainel}
          role="dialog"
          aria-label={`Calendário de ${rotulo.toLowerCase()}`}
          // Focável só por clique: barra de rolagem, margens e títulos do painel
          // recebem o foco aqui, e não no conteúdo do modal (que fecharia o calendário).
          tabIndex={-1}
          className="fixed z-50 outline-none flex w-[28.5rem] max-w-[calc(100vw-1rem)] flex-wrap justify-center gap-x-6 gap-y-3 rounded-lg border border-border bg-card p-3 font-normal shadow-[0_12px_32px_rgb(0_0_0/16%)]"
        >
          <div className="w-[15.5rem]">
            <div className="mb-1 flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Mês anterior"
                onClick={() => setFoco(somarMeses(foco, -1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-sm font-semibold" aria-live="polite">
                {nomeMes(foco.mes)} de {foco.ano}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Próximo mês"
                onClick={() => setFoco(somarMeses(foco, 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
            <div
              ref={grade}
              role="grid"
              aria-label={`${NOMES_MESES[foco.mes - 1]} de ${foco.ano}`}
              className="grid grid-cols-7 gap-0.5 text-center"
              onKeyDown={teclaNaGrade}
            >
              {DIAS_SEMANA_CURTOS.map((d, i) => (
                <span key={i} role="columnheader" className="py-1 text-xs text-muted-foreground">
                  {d}
                </span>
              ))}
              {gradeDoMes(foco.ano, foco.mes).map((d) => {
                const selecionado = mesmoDia(atual, d);
                const focado = mesmoDia(foco, d);
                return (
                  <button
                    key={`${d.ano}-${d.mes}-${d.dia}`}
                    type="button"
                    role="gridcell"
                    tabIndex={focado ? 0 : -1}
                    aria-selected={selecionado}
                    aria-label={`${p2(d.dia)}/${p2(d.mes)}/${d.ano}`}
                    onClick={() => {
                      setFoco(d);
                      escolher({ ano: d.ano, mes: d.mes, dia: d.dia });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        escolher({ ano: d.ano, mes: d.mes, dia: d.dia });
                      }
                    }}
                    className={cn(
                      "h-8 rounded-md text-sm tabular-nums transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      !d.doMes && "text-muted-foreground/50",
                      mesmoDia(hoje, d) && !selecionado && "font-semibold text-primary",
                      selecionado &&
                        "bg-primary font-semibold text-primary-foreground hover:bg-primary",
                    )}
                  >
                    {d.dia}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex gap-1.5" aria-label="Hora (24 h)" role="group">
            {(
              [
                ["Hora", HORAS, atual?.hora, (n: number) => escolher({ hora: n })],
                ["Min", MINUTOS, atual?.minuto, (n: number) => escolher({ minuto: n })],
              ] as const
            ).map(([titulo, itens, marcado, escolherItem]) => (
              <div key={titulo} className="flex w-14 flex-col">
                <span className="pb-1 text-center text-xs text-muted-foreground">{titulo}</span>
                <div
                  role="listbox"
                  aria-label={titulo === "Hora" ? "Hora" : "Minuto"}
                  className="relative h-[13.25rem] overflow-y-auto rounded-md border border-border p-0.5"
                >
                  {itens.map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="option"
                      aria-selected={marcado === n}
                      data-selecionado={marcado === n}
                      onClick={() => escolherItem(n)}
                      className={cn(
                        "block h-8 w-full rounded text-sm tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        marcado === n &&
                          "bg-primary font-semibold text-primary-foreground hover:bg-primary",
                      )}
                    >
                      {p2(n)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex w-full items-center justify-between gap-2 border-t border-border pt-2">
            <span className="text-xs text-muted-foreground">
              Digite também: DD/MM/AAAA e HH:mm (24 h)
            </span>
            <div className="flex gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  const agora = partesDataHora(agoraLocal())!;
                  setFoco(agora);
                  escolher(agora);
                }}
              >
                Agora
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setAberto(false);
                  botao.current?.focus();
                }}
              >
                Concluir
              </Button>
            </div>
          </div>
        </div>
      )}

      <span
        id={idAjuda}
        role={mensagemErro ? "alert" : undefined}
        className={cn(
          "mt-1 block text-xs font-normal",
          mensagemErro ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {mensagemErro ?? (resumo || "DD/MM/AAAA e HH:mm, em 24 horas")}
      </span>
    </div>
  );
}

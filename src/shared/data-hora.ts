/**
 * Datas e horas do Clube em pt-BR (DD/MM/AAAA, 24 h).
 *
 * O valor interno é o texto "AAAA-MM-DDTHH:mm" (hora de parede, sem fuso),
 * o mesmo que o antigo `datetime-local` gravava, então rascunhos salvos
 * continuam valendo. Toda conversão aqui é feita só com números e texto:
 * nada passa por `new Date(texto)`, que interpreta no fuso do computador e
 * pode mover a hora (ex.: horário de verão) antes de ir para a planilha.
 * `Date.UTC` só é usado para descobrir o dia da semana, que não depende de fuso.
 */

export interface PartesDataHora {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
}

export interface DiaCalendario {
  ano: number;
  mes: number;
  dia: number;
  doMes: boolean;
}

export const NOMES_MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

/** Cabeçalho do calendário, de domingo a sábado. */
export const DIAS_SEMANA_CURTOS = ["D", "S", "T", "Q", "Q", "S", "S"] as const;
const DIAS_SEMANA = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
] as const;

const p2 = (n: number) => String(n).padStart(2, "0");

export function diasNoMes(ano: number, mes: number): number {
  if (mes === 2) return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

function dataExiste(ano: number, mes: number, dia: number): boolean {
  return (
    ano >= 1900 && ano <= 9999 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasNoMes(ano, mes)
  );
}

/** 0 = domingo. */
export function diaDaSemana(ano: number, mes: number, dia: number): number {
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

/** Lê o valor interno. Aceita também "AAAA-MM-DD" de rascunhos antigos (00:00). */
export function partesDataHora(valor: string): PartesDataHora | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(
    (valor ?? "").trim(),
  );
  if (!m) return null;
  const [ano, mes, dia, hora, minuto] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0"].map(
    Number,
  ) as [number, number, number, number, number];
  if (!dataExiste(ano, mes, dia) || hora > 23 || minuto > 59) return null;
  return { ano, mes, dia, hora, minuto };
}

export function montarDataHora(p: PartesDataHora): string {
  return `${p.ano}-${p2(p.mes)}-${p2(p.dia)}T${p2(p.hora)}:${p2(p.minuto)}`;
}

/** "DD/MM/AAAA" digitado → partes, ou null se o dia não existe. */
export function lerDataBR(texto: string): { ano: number; mes: number; dia: number } | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((texto ?? "").trim());
  if (!m) return null;
  const [dia, mes, ano] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return dataExiste(ano, mes, dia) ? { ano, mes, dia } : null;
}

/** "HH:mm" (00:00 a 23:59) → partes, ou null. */
export function lerHoraBR(texto: string): { hora: number; minuto: number } | null {
  const m = /^(\d{2}):(\d{2})$/.exec((texto ?? "").trim());
  if (!m) return null;
  const [hora, minuto] = [Number(m[1]), Number(m[2])];
  return hora <= 23 && minuto <= 59 ? { hora, minuto } : null;
}

export function combinarDataHoraBR(data: string, hora: string): string | null {
  const d = lerDataBR(data);
  const h = lerHoraBR(hora);
  return d && h ? montarDataHora({ ...d, ...h }) : null;
}

export function formatarDataBR(valor: string): string {
  const p = partesDataHora(valor);
  return p ? `${p2(p.dia)}/${p2(p.mes)}/${p.ano}` : "";
}

export function formatarHoraBR(valor: string): string {
  const p = partesDataHora(valor);
  return p ? `${p2(p.hora)}:${p2(p.minuto)}` : "";
}

export function formatarDataHoraBR(valor: string): string {
  const p = partesDataHora(valor);
  return p ? `${formatarDataBR(valor)} ${formatarHoraBR(valor)}` : "";
}

/** "quarta-feira, 09/12/2026 às 17:00": resumo abaixo do campo. */
export function descreverDataHoraBR(valor: string): string {
  const p = partesDataHora(valor);
  if (!p) return "";
  return `${DIAS_SEMANA[diaDaSemana(p.ano, p.mes, p.dia)]}, ${formatarDataBR(valor)} às ${formatarHoraBR(valor)}`;
}

/** Máscara de digitação: só dígitos, barras inseridas sozinhas. */
export function mascararDataBR(texto: string): string {
  const d = (texto ?? "").replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export function mascararHoraBR(texto: string): string {
  const d = (texto ?? "").replace(/\D/g, "").slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

/** Texto gravado nas colunas "Ativar em"/"Inativar em" da planilha do Clube. */
export function dataHoraParaClube(valor: string): string {
  const p = partesDataHora(valor);
  return p ? `${formatarDataBR(valor)} ${p2(p.hora)}:${p2(p.minuto)}:00` : "";
}

/** O formato interno tem largura fixa, então a ordem do texto é a do tempo. */
export function compararDataHora(a: string, b: string): number {
  const x = partesDataHora(a);
  const y = partesDataHora(b);
  if (!x || !y) return Number.NaN;
  const ma = montarDataHora(x);
  const mb = montarDataHora(y);
  return ma < mb ? -1 : ma > mb ? 1 : 0;
}

/** Erro do período, ou null. Campos vazios ou inválidos são avisados à parte. */
export function erroPeriodoClube(ativarEm: string, inativarEm: string): string | null {
  const ordem = compararDataHora(ativarEm, inativarEm);
  if (Number.isNaN(ordem) || ordem < 0) return null;
  return "“Inativar em” precisa ser depois da “Ativação automática”.";
}

/** 6 semanas (42 dias) a partir do domingo anterior ao dia 1. */
export function gradeDoMes(ano: number, mes: number): DiaCalendario[] {
  const inicio = diaDaSemana(ano, mes, 1);
  const anterior = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
  const seguinte = mes === 12 ? { ano: ano + 1, mes: 1 } : { ano, mes: mes + 1 };
  const diasAnterior = diasNoMes(anterior.ano, anterior.mes);
  const grade: DiaCalendario[] = [];
  for (let i = inicio - 1; i >= 0; i--)
    grade.push({ ...anterior, dia: diasAnterior - i, doMes: false });
  for (let dia = 1; dia <= diasNoMes(ano, mes); dia++) grade.push({ ano, mes, dia, doMes: true });
  for (let dia = 1; grade.length < 42; dia++) grade.push({ ...seguinte, dia, doMes: false });
  return grade;
}

/** Agora, na hora de parede do computador, sem segundos. */
export function agoraLocal(agora = new Date()): string {
  return montarDataHora({
    ano: agora.getFullYear(),
    mes: agora.getMonth() + 1,
    dia: agora.getDate(),
    hora: agora.getHours(),
    minuto: agora.getMinutes(),
  });
}

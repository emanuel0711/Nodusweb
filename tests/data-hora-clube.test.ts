/**
 * Datas e horas do "Configurar arquivo do Clube": sempre DD/MM/AAAA e 24 h,
 * sem AM/PM, e o texto gravado na planilha não depende do fuso do computador.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  agoraLocal,
  combinarDataHoraBR,
  compararDataHora,
  dataHoraParaClube,
  descreverDataHoraBR,
  erroPeriodoClube,
  formatarDataBR,
  formatarDataHoraBR,
  formatarHoraBR,
  gradeDoMes,
  lerDataBR,
  lerHoraBR,
  mascararDataBR,
  mascararHoraBR,
  partesDataHora,
} from "../src/shared/data-hora.ts";
import { motivoBloqueioExportacao } from "../src/modules/ofertas/exportacao-clube.ts";
import type { Oferta } from "../src/modules/ofertas/processar-ofertas.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

test("data-hora: lê o valor interno (AAAA-MM-DDTHH:mm) e rascunhos antigos só com data", () => {
  assert.deepEqual(partesDataHora("2026-12-09T17:05"), {
    ano: 2026,
    mes: 12,
    dia: 9,
    hora: 17,
    minuto: 5,
  });
  assert.deepEqual(partesDataHora("2026-12-09T17:05:00"), {
    ano: 2026,
    mes: 12,
    dia: 9,
    hora: 17,
    minuto: 5,
  });
  assert.deepEqual(partesDataHora("2026-12-09"), {
    ano: 2026,
    mes: 12,
    dia: 9,
    hora: 0,
    minuto: 0,
  });
  for (const invalido of ["", "2026-02-30T10:00", "2026-13-01T10:00", "2026-12-09T24:00", "x"])
    assert.equal(partesDataHora(invalido), null, invalido);
});

test("data-hora: formata em pt-BR com 24 h, nunca AM/PM nem MM/DD", () => {
  assert.equal(formatarDataBR("2026-12-09T17:00"), "09/12/2026");
  assert.equal(formatarHoraBR("2026-12-09T17:00"), "17:00");
  assert.equal(formatarHoraBR("2026-12-13T00:05"), "00:05");
  assert.equal(formatarDataHoraBR("2026-12-13T22:00"), "13/12/2026 22:00");
  assert.equal(formatarDataHoraBR(""), "");
  assert.equal(descreverDataHoraBR("2026-12-09T17:00"), "quarta-feira, 09/12/2026 às 17:00");
  assert.doesNotMatch(formatarDataHoraBR("2026-12-13T22:00"), /AM|PM/i);
});

test("data-hora: digitação com máscara DD/MM/AAAA e HH:mm", () => {
  assert.equal(mascararDataBR("0"), "0");
  assert.equal(mascararDataBR("091"), "09/1");
  assert.equal(mascararDataBR("09122026"), "09/12/2026");
  assert.equal(mascararDataBR("09/12/2026 extra 99"), "09/12/2026");
  assert.equal(mascararDataBR("ab"), "");
  assert.equal(mascararHoraBR("17"), "17");
  assert.equal(mascararHoraBR("173"), "17:3");
  assert.equal(mascararHoraBR("1730"), "17:30");
  assert.equal(mascararHoraBR("17:30:59"), "17:30");
});

test("data-hora: valida dia, mês, bissexto e hora 24 h", () => {
  assert.deepEqual(lerDataBR("29/02/2028"), { ano: 2028, mes: 2, dia: 29 });
  assert.equal(lerDataBR("29/02/2027"), null);
  assert.equal(lerDataBR("31/04/2026"), null);
  assert.equal(lerDataBR("12/13/2026"), null, "formato americano não passa");
  assert.equal(lerDataBR("9/12/2026"), null);
  assert.equal(lerDataBR("09/12/26"), null);
  assert.deepEqual(lerHoraBR("23:59"), { hora: 23, minuto: 59 });
  assert.deepEqual(lerHoraBR("00:00"), { hora: 0, minuto: 0 });
  assert.equal(lerHoraBR("24:00"), null);
  assert.equal(lerHoraBR("12:60"), null);
  assert.equal(lerHoraBR("5 PM"), null);
  assert.equal(combinarDataHoraBR("09/12/2026", "17:00"), "2026-12-09T17:00");
  assert.equal(combinarDataHoraBR("09/12/2026", "7:00"), null);
});

test("data-hora: texto da planilha do Clube não muda com o fuso do computador", () => {
  const fusoOriginal = process.env.TZ;
  try {
    for (const fuso of [
      "America/Sao_Paulo",
      "America/Los_Angeles",
      "Asia/Tokyo",
      "Pacific/Kiritimati",
      "UTC",
    ]) {
      process.env.TZ = fuso;
      assert.equal(dataHoraParaClube("2026-12-09T17:00"), "09/12/2026 17:00:00", fuso);
      assert.equal(dataHoraParaClube("2026-12-31T23:59"), "31/12/2026 23:59:00", fuso);
      // 02:30 não existe em Los Angeles nesse dia (horário de verão). O
      // `new Date()` antigo empurrava para 03:30; o texto deve ficar intacto.
      assert.equal(dataHoraParaClube("2026-03-08T02:30"), "08/03/2026 02:30:00", fuso);
    }
  } finally {
    if (fusoOriginal === undefined) delete process.env.TZ;
    else process.env.TZ = fusoOriginal;
  }
  assert.equal(dataHoraParaClube(""), "");
  assert.equal(dataHoraParaClube("lixo"), "");
});

test("data-hora: comparação e período (Inativar em depois da Ativação)", () => {
  assert.ok(compararDataHora("2026-12-09T17:00", "2026-12-13T22:00") < 0);
  assert.ok(compararDataHora("2026-12-09T17:00", "2026-12-09T17:00") === 0);
  assert.ok(compararDataHora("2026-12-10T00:00", "2026-12-09T23:59") > 0);
  assert.equal(erroPeriodoClube("2026-12-09T17:00", "2026-12-13T22:00"), null);
  assert.match(erroPeriodoClube("2026-12-09T17:00", "2026-12-09T17:00") ?? "", /depois/);
  assert.match(erroPeriodoClube("2026-12-09T17:00", "2026-12-08T17:00") ?? "", /depois/);
  assert.equal(erroPeriodoClube("", "2026-12-08T17:00"), null, "vazio é avisado em outro lugar");
});

test("data-hora: grade do calendário começa no domingo e tem 6 semanas", () => {
  const grade = gradeDoMes(2026, 12);
  assert.equal(grade.length, 42);
  // 01/12/2026 é terça: domingo 29/11 e segunda 30/11 vêm antes.
  assert.deepEqual(grade[0], { ano: 2026, mes: 11, dia: 29, doMes: false });
  assert.deepEqual(grade[2], { ano: 2026, mes: 12, dia: 1, doMes: true });
  assert.deepEqual(
    grade.filter((d) => d.doMes).map((d) => d.dia),
    Array.from({ length: 31 }, (_, i) => i + 1),
  );
  assert.deepEqual(grade[41], { ano: 2027, mes: 1, dia: 9, doMes: false });
  assert.equal(gradeDoMes(2028, 2).filter((d) => d.doMes).length, 29);
});

test("data-hora: agoraLocal usa o relógio local arredondado ao minuto", () => {
  assert.match(agoraLocal(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  assert.equal(agoraLocal(new Date(2026, 11, 9, 17, 4, 59)), "2026-12-09T17:04");
});

const ofertaOk = {
  nome: "X",
  preco: 5,
  precoClube: 4,
  limiteBruto: "",
  limite: null,
  unidade: "Unidade",
  porQuilo: false,
  ean: "789",
  codigo: "789",
  codigoInterno: "",
  codigos: ["789"],
  excecoes: [],
  imagem: "",
  encontrado: "X",
  nota: 1,
} as unknown as Oferta;

test("exportação: data inválida ou Inativar em antes da Ativação bloqueiam a planilha", () => {
  const campos = {
    carrossel: "6431 - Promoções",
    ativarEm: "2026-12-09T17:00",
    inativarEm: "2026-12-13T22:00",
  };
  assert.equal(motivoBloqueioExportacao([ofertaOk], campos, null), null);
  assert.match(
    motivoBloqueioExportacao([ofertaOk], { ...campos, inativarEm: "2026-12-09T17:00" }, null) ?? "",
    /Inativar em.*depois/,
  );
  assert.match(
    motivoBloqueioExportacao([ofertaOk], { ...campos, ativarEm: "2026-02-30T10:00" }, null) ?? "",
    /Ativação automática.*inválida/,
  );
});

test("modal do Clube: sem datetime-local nativo, sem AM/PM e com máscara pt-BR", async () => {
  // Comentários podem citar o campo antigo; só o código conta.
  const semComentarios = (texto: string) => texto.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  const tela = semComentarios(await ler("src/routes/_authenticated/ofertas.tsx"));
  const campo = semComentarios(await ler("src/components/CampoDataHora.tsx"));
  assert.doesNotMatch(tela, /datetime-local|showPicker/);
  assert.doesNotMatch(campo, /datetime-local|showPicker|hour12:\s*true|\b(AM|PM)\b/);
  assert.match(tela, /<CampoDataHora/);
  assert.match(campo, /DD\/MM\/AAAA/);
  assert.match(campo, /HH:mm/);
  // Escape fecha só o calendário, não o modal; clique fora também fecha.
  assert.match(campo, /Escape/);
  assert.match(campo, /pointerdown/);
  // O hook usa a conversão sem fuso na exportação.
  const hook = await ler("src/modules/ofertas/use-ofertas.ts");
  assert.match(hook, /dataHoraParaClube\(ativarEm\)/);
  assert.match(hook, /dataHoraParaClube\(inativarEm\)/);
  assert.doesNotMatch(hook, /function dataParaClube/);
});

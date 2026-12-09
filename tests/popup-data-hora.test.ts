/**
 * Calendário do "Configurar arquivo do Clube" como pop-up flutuante: abre
 * colado ao campo, vira para cima quando falta espaço embaixo e nunca sai da
 * janela. O pop-up não empurra o layout do modal nem cria barra de rolagem.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { posicionarPopup } from "../src/shared/posicionar-popup.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

const janela = { largura: 1536, altura: 732 };
const popup = { largura: 400, altura: 310 };
const ancora = (topo: number, esquerda = 540, largura = 455, altura = 40) => ({
  topo,
  esquerda,
  base: topo + altura,
  direita: esquerda + largura,
});

test("pop-up: abre logo abaixo do campo quando cabe", () => {
  const p = posicionarPopup(ancora(318), popup, janela);
  assert.deepEqual(p, { topo: 318 + 40 + 6, esquerda: 540, lado: "abaixo" });
});

test("pop-up: vira para cima quando não cabe embaixo", () => {
  const p = posicionarPopup(ancora(420), popup, janela);
  assert.equal(p.lado, "acima");
  assert.equal(p.topo, 420 - 6 - 310);
});

test("pop-up: sem espaço em nenhum lado, fica dentro da janela pelo lado maior", () => {
  const baixa = { largura: 1536, altura: 500 };
  const p = posicionarPopup(ancora(200), popup, baixa);
  assert.ok(p.topo >= 8, `topo ${p.topo}`);
  assert.ok(p.topo + popup.altura <= baixa.altura - 8, `base ${p.topo + popup.altura}`);
  const minuscula = { largura: 1536, altura: 300 };
  assert.equal(posicionarPopup(ancora(100), popup, minuscula).topo, 8, "maior que a janela: topo");
});

test("pop-up: não passa da borda direita nem da esquerda", () => {
  assert.equal(posicionarPopup(ancora(300, 1300, 200), popup, janela).esquerda, 1536 - 8 - 400);
  assert.equal(posicionarPopup(ancora(300, -20, 200), popup, janela).esquerda, 8);
  const estreita = { largura: 360, altura: 732 };
  assert.equal(posicionarPopup(ancora(300, 10, 300), popup, estreita).esquerda, 8);
});

test("campo: calendário flutua (fixed), mede a posição e não entra no fluxo do modal", async () => {
  const campo = await ler("src/components/CampoDataHora.tsx");
  assert.match(campo, /posicionarPopup\(/);
  assert.match(campo, /className="fixed /);
  assert.doesNotMatch(campo, /className="mt-2 flex flex-wrap/, "painel não fica mais no fluxo");
  // Acompanha rolagem e redimensionamento enquanto aberto.
  assert.match(campo, /addEventListener\("resize"/);
  assert.match(campo, /addEventListener\("scroll", [^,]+, true\)/);
  // Mantém o visual e as ações.
  for (const texto of ["Hora", "Min", "Agora", "Concluir", "DD/MM/AAAA", "HH:mm"])
    assert.ok(campo.includes(texto), texto);
});

test("modal do Clube: pop-up pode passar da borda do modal (sem overflow escondido)", async () => {
  const tela = await ler("src/routes/_authenticated/ofertas.tsx");
  assert.match(tela, /<DialogContent className="flex flex-col overflow-visible">/);
});

import { readFile, writeFile } from "node:fs/promises";
import { recalcularScoreImagem } from "../src/modules/imagens/score-imagem.ts";
import { candidatoElegivelAprovacaoAutomatica } from "../src/modules/imagens/identidade-imagem.ts";

const entrada = process.argv[2] ?? "docs/avaliacoes/imagens/matriz-precisao-imagens.json";
const destino = process.argv[3];
const matriz = JSON.parse(await readFile(entrada, "utf8"));

const itens = matriz.items.map((item) => {
  const candidato = recalcularScoreImagem(
    {
      url: item.candidateUrl,
      titulo: item.candidateTitle,
      source: item.source,
      score: 0,
      scoreDetails: [],
      width: item.width,
      height: item.height,
      backgroundScore: item.backgroundScore,
      eanExato: item.eanExact,
    },
    item.target,
    item.productType,
  );
  return {
    id: item.id,
    scenario: item.scenario,
    identityExpectation: item.identityExpectation,
    qualityLabel: item.qualityLabel,
    currentScore: candidato.score,
    oldAutomaticApprovalByScore: candidato.score >= 50,
    identityState: candidato.identidade?.estado,
    conflictDimensions: candidato.identidade?.conflitos ?? [],
    automaticApprovalEligible: candidatoElegivelAprovacaoAutomatica(candidato, 50),
    identityDimensions: candidato.identidade?.dimensoes,
    scoreDetails: candidato.scoreDetails,
  };
});

const incompatíveis = itens.filter((item) => item.identityExpectation === "INCOMPATIBLE");
const relatório = {
  generatedAt: new Date().toISOString(),
  totalCases: itens.length,
  incompatibleCases: incompatíveis.length,
  incompatibleAboveOldAutomaticThreshold: incompatíveis.filter(
    (item) => item.oldAutomaticApprovalByScore,
  ).length,
  incompatibleEligibleAfterIdentityGate: incompatíveis.filter(
    (item) => item.automaticApprovalEligible,
  ).length,
  humanVerifiedCases: itens.filter((item) => item.qualityLabel !== "UNVERIFIED").length,
  items: itens,
  limitation:
    "The matrix characterizes textual identity risk. Human image-quality labels remain authoritative and are all unverified.",
};

const saída = `${JSON.stringify(relatório, null, 2)}\n`;
if (destino) await writeFile(destino, saída);
process.stdout.write(saída);

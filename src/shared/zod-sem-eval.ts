import { config } from "zod";

/**
 * Desliga a compilação de esquemas do Zod. Ao montar o primeiro `z.object`, ele testa
 * se pode criar código em tempo de execução, e a CSP registra isso como `eval` mesmo
 * com o erro capturado.
 * A validação e as mensagens são as mesmas nos dois modos.
 *
 * Chame no topo de cada módulo do navegador que monta esquemas, antes do primeiro deles.
 * É uma função, e não um import solto, porque `"sideEffects": false` no package.json
 * descarta do pacote os módulos importados só pelo efeito. Fora dos `*.functions.ts`:
 * o esquema deles só existe no servidor, sem CSP, e a chamada levaria o Zod às telas.
 */
export function desligarEvalDoZod(): void {
  config({ jitless: true });
}

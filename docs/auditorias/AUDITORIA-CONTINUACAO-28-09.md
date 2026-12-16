# Continuação da auditoria — 28/09/2026

Este relatório complementa os relatórios de 25/09. A Fase 1 não foi refeita. Alterações anteriores e a migração atômica já aplicada foram preservadas.

## Situação por fase

| Fase | Situação | Limite da conclusão |
|---|---|---|
| 1 | Concluída anteriormente; preservada | Sem repetição da auditoria inicial. |
| 2 | Validações externas pendentes | Código das pendências corrigido e verificações disponíveis aprovadas. Google, recuperação completa, segunda conta real e JWT expirado assinado ainda não constituem E2E aprovado. Usuário está executando Google/recuperação. |
| 3 | Concluída | Candidatos revisados, D removidos, B preservados, testes/TypeScript/lint aprovados. |
| 4 | Revisão e melhorias concluídas, com limites de medição documentados | Medição real de uma busca e cache, cancelamento e divisão do bundle. Não é benchmark de produção nem garantia de latência para todos os produtos. |

## Estabilidade e autenticação

- Operações de catálogo, importação, ofertas, histórico e imagens capturam a identidade e o token no início; AbortController cancela na desmontagem/troca de conta. O cliente de operação não reutiliza a sessão mutável do navegador e desativa retries automáticos de RPC mutável.
- Edição de produto compara updated_at e informa conflito em vez de sobrescrever silenciosamente uma edição concorrente.
- Importação sem imagem no CSV não reenvia uma imagem antiga do cache: a RPC mantém a imagem atual do banco. Importações têm trava local contra duplo envio; a exclusão entre chamadas concorrentes continua na RPC já migrada.
- Processamento incremental de ofertas verifica cancelamento antes/depois de ceder execução. Importar/exportar carrega XLSX somente quando necessário.
- Busca de imagens possui aquisição condicional por produto e timestamp. Uma busca atrasada não sobrescreve uma imagem alterada manualmente. Trabalhadores são aguardados com allSettled e itens processing abandonados voltam a ser elegíveis após 15 minutos.
- A busca cancelada não inicia fabricantes/varejistas nem preenche cache com resultado cancelado. Cancelar um consumidor não cancela outro consumidor independente.
- Finalização de login deduplicada; listener não aguarda chamadas Supabase dentro do lock de autenticação. Callback fica centralizado em /auth.
- Aceite OAuth é específico do fluxo, com nonce e validade de 15 minutos em sessionStorage. Marcador global antigo não é aceito como autorização de outra conta. Gravação usa o token capturado e pode ser cancelada.
- Erros retornados no callback informam link expirado/cancelamento sem refletir texto arbitrário da URL. Falha de rede ao validar sessão não é rotulada como token inválido; continua sem liberar o handler.
- Logout trata erros e tem uma única autoridade de redirecionamento. Área autenticada esconde dados e limpa cache ao encerrar/trocar/expirar a sessão.
- Rascunho antigo sem identificação não é atribuído automaticamente a uma conta. A interface permite recuperar a entrada mediante confirmação de propriedade; códigos/imagens são recalculados e o original fica preservado. Memórias antigas sem dono não são sincronizadas automaticamente.

### Evidências reais, além de testes unitários

1. Login feito pelo usuário no Edge em 25/09, painel e dados reais carregados. Em 28/09 a sessão persistiu e o painel abriu novamente.
2. Três server functions de imagem chamadas pelo transporte TanStack com sessão real: base 2203 ms, fabricante 2202 ms, varejista 2202 ms. Entrada diagnóstica `##`, zero candidatos esperado. Isso prova autenticação/execução, não qualidade de busca.
3. Duas chamadas REST de import_catalog iniciadas a 0 e 0,4 ms, finalizadas a 580,2 e 521,2 ms. Uma inseriu 1; a outra ignorou 1. Banco terminou com 1 produto, sem duplicidade. Timestamps de transação separados por aproximadamente 1,4 ms. Requisições independentes sobrepostas; os PIDs das conexões não foram instrumentados.
4. Edição otimista em transações separadas: primeira edição = 1 registro; tentativa com versão antiga = 0. Fixture excluída depois. Não é alegação de teste de carga.
5. Produto e dois históricos da importação concorrente foram excluídos por IDs/categoria exclusivos; consulta final confirmou zero restantes.
6. Logout no Edge em 28/09 retornou /auth. Abrir /catalogo sem sessão retornou /auth sem exibir catálogo.
7. Seis rejeições HTTP reais após as últimas mudanças: três handlers sem credencial e com token malformado. TanStack serializa o erro com HTTP 200; o teste verifica Unauthorized no corpo, não apenas status.
8. Autenticação com JWT expirado assinado e troca entre duas contas reais: BLOQUEADO POR AMBIENTE — não há segunda credencial/fixture de token expirado fornecida. Testes com verificador simulado não são tratados como E2E.
9. Google e recuperação completa: aguardando execução do usuário na tela local. Alteração de senha exige participação do usuário; nenhuma senha foi lida, registrada ou modificada pelo agente.

A rota temporária /auditoria-local foi removida de src e da árvore de rotas. Código de diagnóstico ficou fora da árvore publicável, em ../auditoria-local-validacao.tsx. Nenhum token é incluído nos relatórios. .env.local contém configuração pública local e é ignorado pelo Git.

## Código sem uso, duplicações e arquitetura

Inventário final: 88 arquivos de código/testes no grafo e 1844 declarações no scanner. Classificação revisada em auditoria-classificacao-final.json; nenhum C sem justificativa permanece.

- 42 arquivos D removidos nesta continuação: componentes shadcn sem consumidores, use-mobile e wrappers/módulos de imagem/regras abandonados. A lista exata (auditoria-dead-code-revisado.json) foi removida em 16/12/2026, pois todos os arquivos listados já não existiam.
- Também removidos utilitários abandonados de comparação de texto/limite e a aprovação manual em massa sem consumidor de interface. A seleção de EANs vigente e a aprovação automática de imagens permanecem.
- B preservados: client.server.ts administrativo, tipos gerados Supabase e contratos da árvore de rotas. Wrappers ainda consumidos de src/lib permanecem por compatibilidade.
- Exportação de planilhas classificada A após segunda investigação: chamada por import dinâmico em use-ofertas; a contagem estática de referências não detectou esse vínculo.
- createSupabaseFetch foi consolidado: havia três implementações equivalentes. Testes garantem preservação do Bearer do usuário, apikey e headers de Request/init, sem transformar chave moderna em JWT.
- ResumoImportacao usa um tipo compartilhado em vez de interfaces repetidas.
- Responsabilidade de sessão/cancelamento foi centralizada em useOperacoesConta; campos puros de planilha foram separados do módulo XLSX; aceite OAuth e recuperação de entrada legada têm funções próprias testáveis.
- Estado duplicado de usuário no AppShell foi substituído pelo contexto autenticado, eliminando outra consulta getUser nesse componente.
- Componentes grandes de catálogo/ofertas ainda coordenam UI, mas regras de matching, códigos e importação ficam nos módulos. Não houve reescrita geral nem fragmentação apenas para diminuir linhas.
- Consultas com filtros diferentes, identificação por código interno/EAN e políticas distintas de fonte de imagem não foram unificadas: sem equivalência de comportamento demonstrada.
- Dependências do pacote usadas pelo scaffolding removido não foram removidas manualmente do lockfile. Código sem alcance não integra o bundle; não há alegação de redução equivalente no tamanho da instalação.

## Performance

### Medição real no Edge (28/09)

Produto consultado: REFRIG PEPSI 2L PET, EAN 7892840800000. Sem gravar resultados no catálogo.

| Medição | Tempo | Candidatos | JSON da resposta |
|---|---:|---:|---:|
| Fonte base | 7374 ms | 1 | 617 bytes |
| Fabricante | 91 ms | 0 | 35 bytes |
| Varejista | 4815 ms | 2 | 530 bytes |
| Busca completa, cache da aplicação frio | 8598 ms | 3 | 1632 bytes |
| Repetição pelo cache da aplicação | < 1 ms (arredondado a 0) | 3 | — |

As fontes foram medidas individualmente antes da busca completa. Portanto, conexões e caches externos podem já estar aquecidos; os tempos NÃO devem ser somados nem usados como comparação antes/depois. São tempos vistos pelo cliente, incluindo transporte/autenticação, não CPU isolada de cada servidor. Tamanho é JSON serializado, não bytes de transferência HTTP/compressão.

### Caminho e decisões

Catálogo → fila até 250 → até 12 trabalhadores → base GTIN → fabricante se insuficiente → varejistas se insuficiente → score/top 5 → gravações → invalidação/render.

- Cache TTL 15 minutos e máximo 300 entradas; chamadas sem signal compartilham busca em andamento. Consumidores canceláveis ficam independentes. Teste controlado confirma uma sequência base/fabricante/web para duas chamadas simultâneas e nenhuma chamada adicional na repetição em cache.
- Downloads possuem limite de tamanho, timeout durante corpo e cancelamento, já testados com servidor HTTP local. Não foi aumentada concorrência: fontes internas já fazem paralelismo e multiplicar trabalhadores pode piorar pressão de rede/memória.
- Imagens usam lazy loading e contain. CSS não reduz o tamanho da URL original. Thumbnails dedicados exigem pipeline/cache próprios; não foram introduzidos sem medição representativa de bytes das imagens.
- Atualização visual do lote continua ao final da invalidação geral, com contadores durante execução. Atualizar todas as queries a cada imagem causaria mais consultas; não foi feito sem perfil de custo.
- Renders React, tempo até primeira imagem pintada, número de subrequests externos e CPU por fonte não foram instrumentados. Não há números inventados nem alegação de otimização dessas métricas.
- Planilhas: chunk separado no build cliente de 422,52 kB (141,47 kB gzip). Importação/exportação carregam esse módulo sob demanda; regras puras não dependem de XLSX. Parsing XLSX ainda é síncrono quando iniciado, sem promessa de worker que não existe.
- Matching incremental e cancelável preserva as mesmas regras/códigos; testes de equivalência continuam passando. Nenhuma regra específica de produto foi acrescentada.
- Catálogo/React Query: invalidação por conta e após mutações preservada; cache manual possui geração de invalidação; rascunho lido uma vez e serializado com debounce, sem mapas derivados pesados.

## Validação final

- 183 testes aprovados, zero falhas.
- TypeScript: aprovado.
- ESLint: zero erros, um aviso de Fast Refresh preexistente em components/ui/button.tsx, exportação de buttonVariants.
- HTTP: 6 rejeições reais adicionais aprovadas.
- Build cliente: compilou, 12,54 s; SSR: compilou, 1,47 s.
- Build integral: falhou em nitro:externals com `EPERM: operation not permitted, readlink 'C:\Users\Economix'`.
- **CÓDIGO VALIDADO, BUILD BLOQUEADO PELO AMBIENTE**. Configuração não alterada para mascarar esse erro. Log completo em auditoria-build.log.
- Testes estáticos de CSS não são apresentados como teste visual completo desktop/mobile.

## Arquivos principais alterados nesta continuação

- src/hooks/use-operacoes-conta.ts
- src/integrations/supabase/{cliente-operacao,fetch,client,client.server,auth-middleware}.ts
- src/routes/auth.tsx; src/routes/__root.tsx; src/routes/_authenticated/{route,ofertas}.tsx
- src/components/AppShell.tsx
- src/shared/{aceite-oauth,callback-auth,texto,recuperar-ofertas}.ts
- src/modules/catalogo/{catalogo,use-catalogo,use-historico-importacoes}.ts
- src/modules/ofertas/{use-ofertas,processar-ofertas}.ts
- src/modules/planilhas/{planilha,campos}.ts
- src/modules/imagens/{use-imagens-pendentes,buscar-imagem.functions,busca-imagens.functions,busca-fabricantes.functions,busca-web-imagens.functions}.ts
- src/routeTree.gen.ts regenerado pelo framework, sem rota de diagnóstico.
- Testes de aceite OAuth, operações por conta, callback, cache/cancelamento de imagens, fetch Supabase, recuperação legada, processamento e importação.
- Inventários e relatórios de auditoria; 42 remoções discriminadas no ledger.

## Publicação e pendências externas

Publicação concluída pelo Edge diretamente no branch `main` em 29/09, sem push por Git local:

- `fc56927486c2cf95615ff331b0f715a4e7d79062` — Corrige isolamento de sessões, importações concorrentes e cancelamento de operações.
- `e09043513c08c8a4d180640bd18ea3341e873f5a` — Completa publicação do módulo de imagens e dos testes SQL da auditoria.

Após o primeiro commit, uma comparação da cópia publicada com o conjunto validado encontrou quatro divergências de transferência. O segundo commit acrescentou `buscar-imagem.functions.ts` e os dois testes SQL ausentes e removeu `confianca-google.ts`, comprovadamente obsoleto. O commit foi conferido no GitHub com esses quatro arquivos.

Pendências: retorno dos testes Google/recuperação; validação com segunda conta/token expirado real; build Nitro em ambiente com acesso filesystem apropriado ou CI. Não declarar auditoria integral/E2E completo nem implantação bem-sucedida sem essas evidências.

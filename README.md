# NODUS

Plataforma para organizar dados, produtos e processos do varejo em um só lugar.

O projeto começou focado em automação de ofertas, mas a estrutura foi mantida aberta para crescer para outras rotinas operacionais.

## O que existe hoje

- **Painel:** visão geral da operação.
- **Catálogo:** base de produtos, códigos, custos e imagens.
- **Ofertas:** cruzamento de produtos e preparação de arquivos promocionais.
- **Planilhas:** leitura e geração de CSV/XLSX.
- **Imagens:** busca, validação e preparação das imagens dos produtos.

## Estrutura

```text
src/
├── components/              # Componentes visuais reutilizáveis
├── integrations/            # Supabase e integrações externas
├── modules/
│   ├── catalogo/            # Cadastro e dados dos produtos
│   ├── ofertas/             # Regras e seleção de produtos
│   ├── planilhas/           # Importação e exportação
│   └── imagens/             # Busca e validação de imagens
├── routes/
│   ├── _authenticated/      # Telas internas
│   └── auth.tsx             # Login interno (sem cadastro)
└── shared/                  # Funções compartilhadas
```

## Princípios

- Regras de negócio ficam em módulos, não espalhadas pelas telas.
- EAN e código interno são tratados como identificadores diferentes.
- Dados importados devem ser preservados antes de qualquer transformação.
- Exceções explícitas não devem ser ignoradas pelo matching.
- A IA será uma camada de sugestão para casos ambíguos, sem substituir regras fixas automaticamente.

## Desenvolvimento

O projeto usa **pnpm** (o mesmo gerenciador da CI), com Node 24.

```bash
pnpm config set --location=project --json allowBuilds '{"sharp":true}'  # uma vez, libera o build nativo do sharp
pnpm install --frozen-lockfile
pnpm dev
```

Antes de abrir um PR, rode as mesmas verificações da CI (`.github/workflows/build-and-validate.yml`):

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Testes de interface (Playwright, pasta `e2e/`): compilam o app apontando para um Supabase falso e rodam no Chromium os fluxos principais (importar planilha, revisar, confirmar códigos, exportar para o Clube). Não usam segredos nem chamam o Supabase real.

```bash
pnpm exec playwright install chromium  # uma vez
pnpm test:e2e
```

## Autenticação e senhas

As regras de senha ficam em `src/shared/senha.ts` e são usadas por `src/routes/auth.tsx`:

- **Redefinição de senha:** mínimo de 12 caracteres (o mesmo do painel do Supabase, que também exige maiúsculas, minúsculas, dígitos e símbolos) e máximo de 72 bytes (limite do bcrypt usado pelo Supabase Auth; acentos ocupam 2 bytes e emojis 4). Senhas feitas só de espaços são recusadas.
- **Login:** aceita qualquer senha não vazia. Contas criadas quando o mínimo era menor continuam entrando; a regra nova só vale quando a senha é criada ou trocada.
- **Senha fraca ou vazada:** quando o Supabase Auth recusa a senha, a tela mostra uma mensagem em português em vez do texto original em inglês.

O Nódus é de uso interno e só uma conta entra: não há cadastro público, login com Google nem página pública de apresentação. A lista de acesso fica no banco (`private.usuarios_autorizados`) e é conferida na tela protegida, nas server functions e por RLS. Configuração e verificação: [docs/seguranca/ACESSO-RESTRITO.md](docs/seguranca/ACESSO-RESTRITO.md).

## Documentação

- [Auditorias técnicas](docs/auditorias/)
- [Validações funcionais](docs/validacoes/)
- [Auditoria de segurança](docs/seguranca/AUDITORIA-SEGURANCA.md): achados, correções e testes `tests/seguranca-*.test.ts`
- [Acesso restrito a uma conta](docs/seguranca/ACESSO-RESTRITO.md): auditoria de acesso, passos no Supabase e testes `tests/acesso-restrito.test.ts`
- Armazenamento (plano gratuito, 500 MB): `scripts/sql/relatorio-armazenamento.sql` (só leitura) mostra as maiores tabelas, a memória de códigos e o histórico do pg_cron, que é limpo todo dia (14 dias).

## Evolução

O sistema deve continuar simples, previsível e modular. Novos recursos devem ser adicionados como módulos independentes sempre que possível, evitando aumentar a complexidade das telas existentes.

import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de interface no navegador (Chromium) com o Supabase simulado.
 * `pnpm test:e2e` compila o app apontando para um Supabase falso
 * (https://mock.supabase.co), sobe o servidor Nitro e roda `e2e/`.
 * Nenhuma chamada sai para o Supabase real: as rotas são respondidas
 * por `e2e/apoio/supabase-falso.ts`.
 */
const PORTA = Number(process.env["E2E_PORTA"] ?? 4173);
const executavel = process.env["PLAYWRIGHT_CHROMIUM_EXECUTABLE"];

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  retries: 0,
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORTA}`,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(executavel ? { launchOptions: { executablePath: executavel } } : {}),
      },
    },
  ],
  webServer: {
    command: "pnpm build && node .output/server/index.mjs",
    url: `http://localhost:${PORTA}/auth`,
    reuseExistingServer: !process.env["CI"],
    timeout: 180_000,
    env: {
      PORT: String(PORTA),
      VITE_SUPABASE_URL: "https://mock.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "chave-publica-de-teste",
    },
  },
});

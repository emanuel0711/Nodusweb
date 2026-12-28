/**
 * Proteção contra SSRF (Server-Side Request Forgery) nas buscas de imagem.
 *
 * As server functions de imagem baixam URLs que vêm de páginas de terceiros
 * (resultados do Google, sites de varejistas e fabricantes). Uma dessas páginas
 * pode apontar, de propósito ou não, para endereços internos da infraestrutura
 * (`127.0.0.1`, `169.254.169.254`, rede privada etc.). Este módulo decide se uma
 * URL pode ser buscada pelo servidor.
 *
 * Regras:
 * - Só `http:` e `https:`, nas portas padrão (80 e 443).
 * - Sem usuário/senha embutidos na URL (`https://user:pass@host`).
 * - Sem nomes locais (`localhost`, `*.localhost`, `*.local`, `*.internal`,
 *   nomes sem ponto como `metadata`).
 * - Sem IPs literais de loopback, rede privada, link-local, CGNAT, multicast,
 *   reservados ou "this network", em IPv4 ou IPv6 (inclui IPv4 mapeado ou
 *   traduzido em IPv6 e 6to4).
 *
 * O parser WHATWG (`new URL`) já normaliza formas alternativas de IPv4
 * (`http://2130706433`, `http://0x7f.1`, `http://0177.0.0.1`) para a forma
 * pontuada, então elas também são recusadas.
 *
 * A verificação da URL é feita sem consulta DNS. Um nome público que resolve
 * para IP interno (`127.0.0.1.nip.io`, DNS rebinding) é recusado na conexão por
 * `src/modules/imagens/conexao-segura.ts`, com `enderecoIpPublico`.
 */

/** Converte um IPv4 pontuado em número; `null` se não for IPv4 literal. */
function ipv4ParaNumero(host: string): number | null {
  const partes = host.split(".");
  if (partes.length !== 4) return null;
  let numero = 0;
  for (const parte of partes) {
    if (!/^\d{1,3}$/.test(parte)) return null;
    const valor = Number(parte);
    if (valor > 255) return null;
    numero = numero * 256 + valor;
  }
  return numero;
}

/** Faixas IPv4 que nunca devem ser acessadas pelo servidor: [início, bits do prefixo]. */
const FAIXAS_IPV4_BLOQUEADAS: Array<[string, number]> = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // privada
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (metadados de nuvem)
  ["172.16.0.0", 12], // privada
  ["192.0.0.0", 24], // IETF
  ["192.0.2.0", 24], // documentação
  ["192.168.0.0", 16], // privada
  ["198.18.0.0", 15], // benchmark
  ["198.51.100.0", 24], // documentação
  ["203.0.113.0", 24], // documentação
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reservada e broadcast
];

function ipv4Bloqueado(numero: number): boolean {
  return FAIXAS_IPV4_BLOQUEADAS.some(([inicio, bits]) => {
    const base = ipv4ParaNumero(inicio)!;
    const tamanho = 2 ** (32 - bits);
    return numero >= base && numero < base + tamanho;
  });
}

/** Expande um IPv6 (sem colchetes) em 8 grupos de 16 bits; `null` se inválido. */
function expandirIpv6(host: string): number[] | null {
  let texto = host.toLowerCase();
  // IPv4 embutido no final (ex.: ::ffff:127.0.0.1) vira dois grupos hexadecimais.
  const ipv4Final = texto.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (ipv4Final) {
    const numero = ipv4ParaNumero(ipv4Final[2]!);
    if (numero === null) return null;
    texto = `${ipv4Final[1]}${(numero >>> 16).toString(16)}:${(numero & 0xffff).toString(16)}`;
  }
  const metades = texto.split("::");
  if (metades.length > 2) return null;
  const ler = (parte: string) => (parte ? parte.split(":") : []);
  const inicio = ler(metades[0] ?? "");
  const fim = metades.length === 2 ? ler(metades[1] ?? "") : [];
  const faltando = 8 - inicio.length - fim.length;
  if (metades.length === 1 ? faltando !== 0 : faltando < 1) return null;
  const grupos = [
    ...inicio,
    ...Array<string>(metades.length === 2 ? faltando : 0).fill("0"),
    ...fim,
  ];
  if (grupos.some((grupo) => !/^[0-9a-f]{1,4}$/.test(grupo))) return null;
  return grupos.map((grupo) => parseInt(grupo, 16));
}

function ipv6Bloqueado(grupos: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = grupos;
  const zerosAte5 = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (zerosAte5 && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true; // :: e ::1
  if (zerosAte5 && (g5 === 0xffff || g5 === 0)) {
    // IPv4 mapeado (::ffff:a.b.c.d) ou compatível (::a.b.c.d)
    return ipv4Bloqueado(g6 * 65536 + g7);
  }
  // ::ffff:0:0:0/96 (IPv4 traduzido, SIIT)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) return true;
  if (g0 === 0x2002) return true; // 2002::/16 (6to4, embute um IPv4)
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA, rede privada)
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((g0 & 0xffc0) === 0xfec0) return true; // fec0::/10 (site-local, obsoleta)
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // documentação
  if (g0 === 0x0064 && g1 === 0xff9b) return ipv4Bloqueado(g6 * 65536 + g7); // NAT64
  return false;
}

/**
 * Retorna `true` se o IP (sem colchetes) for público. Formato desconhecido,
 * como IPv6 com zona (`fe80::1%eth0`), é tratado como recusa.
 */
export function enderecoIpPublico(endereco: string): boolean {
  const ipv4 = ipv4ParaNumero(endereco);
  if (ipv4 !== null) return !ipv4Bloqueado(ipv4);
  const ipv6 = expandirIpv6(endereco);
  return ipv6 !== null && !ipv6Bloqueado(ipv6);
}

/** Portas aceitas; vazio é a porta padrão do protocolo. */
const PORTAS_PERMITIDAS = new Set(["", "80", "443"]);

/** Nomes que só existem dentro de uma rede local ou da própria máquina. */
function nomeLocal(host: string): boolean {
  if (!host.includes(".")) return true; // "localhost", "metadata", nomes de intranet
  return /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa)$/.test(host);
}

/**
 * Retorna `true` quando o servidor pode buscar a URL com segurança.
 * Qualquer erro de parsing ou formato inesperado é tratado como recusa.
 */
export function urlExternaPermitida(valor: string): boolean {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (!PORTAS_PERMITIDAS.has(url.port)) return false;
  if (url.username || url.password) return false;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;

  if (host.startsWith("[") && host.endsWith("]")) return enderecoIpPublico(host.slice(1, -1));
  if (ipv4ParaNumero(host) !== null) return enderecoIpPublico(host);

  return !nomeLocal(host);
}

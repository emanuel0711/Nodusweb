import { cn } from "@/lib/utils";

interface LiquidLoaderProps {
  className?: string | undefined;
  /** Sem rótulo o desenho é decorativo, para não repetir o texto do `role="status"` em volta. */
  "aria-label"?: string | undefined;
}

// Cada desenho tem dois comprimentos de onda (56 + 56): deslocar 50% fecha o ciclo sem emenda.
const ONDA_FUNDO = "M0 5c10 0 18-5 28-5s18 5 28 5 18-5 28-5 18 5 28 5v51H0Z";
const ONDA_FRENTE = "M0 0c10 0 18 5 28 5s18-5 28-5 18 5 28 5 18-5 28-5v56H0Z";

export function LiquidLoader({ className, "aria-label": rotulo }: LiquidLoaderProps) {
  return (
    <span
      className={cn("liquid-loader", className)}
      {...(rotulo ? { role: "img", "aria-label": rotulo } : { "aria-hidden": true })}
    >
      <span className="liquid-loader__nivel">
        <svg className="liquid-loader__onda liquid-loader__onda--fundo" viewBox="0 0 112 56">
          <path d={ONDA_FUNDO} />
        </svg>
        <svg className="liquid-loader__onda" viewBox="0 0 112 56">
          <path d={ONDA_FRENTE} />
        </svg>
      </span>
    </span>
  );
}

import { Loader2 } from "lucide-react";
import { LiquidLoader } from "@/components/LiquidLoader";
import { cn } from "@/lib/utils";

interface LoadingStateProps {
  title?: string | undefined;
  description?: string | undefined;
  className?: string | undefined;
  compact?: boolean;
}

interface EstadoDeCargaProps extends LoadingStateProps {
  telaCheia?: boolean;
}

function EstadoDeCarga({
  title = "Carregando",
  description,
  className,
  compact = false,
  telaCheia = false,
}: EstadoDeCargaProps) {
  return (
    <div
      className={cn(
        "nodus-loading",
        compact && "nodus-loading--compact",
        telaCheia && "nodus-loading--tela-cheia",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {telaCheia ? (
        <LiquidLoader />
      ) : (
        <span className="nodus-loading__mark" aria-hidden="true">
          <Loader2 className="size-5 animate-spin" />
        </span>
      )}
      <div>
        <p className="nodus-loading__title">{title}</p>
        {description ? <p className="nodus-loading__description">{description}</p> : null}
      </div>
    </div>
  );
}

export function LoadingState(props: LoadingStateProps) {
  return <EstadoDeCarga {...props} />;
}

export function PageLoading({ title, description }: Omit<LoadingStateProps, "compact">) {
  return (
    <main className="nodus-page-loading">
      <EstadoDeCarga telaCheia title={title} description={description} />
    </main>
  );
}

import { Button } from "@/components/ui/button";

/** Consulta que falhou: diz o que não carregou e deixa tentar de novo no lugar. */
export function AvisoErro({
  mensagem,
  tentarNovamente,
}: {
  mensagem: string;
  tentarNovamente: () => void;
}) {
  return (
    <div role="alert" className="py-4 text-center">
      <p className="font-medium">{mensagem}</p>
      <Button className="mt-3" variant="outline" size="sm" onClick={tentarNovamente}>
        Tentar novamente
      </Button>
    </div>
  );
}

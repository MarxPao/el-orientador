import { Suspense } from "react";
import { ArvoreTabsClient } from "./arvore-tabs-client";

async function ArvoreRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ArvoreTabsClient id={id} />;
}

export default function ArvorePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main className="p-8 text-sm text-locked">Carregando…</main>}>
      <ArvoreRoute params={params} />
    </Suspense>
  );
}

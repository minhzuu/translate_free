"use client";

import { startTransition } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-24">
      <h1 className="text-2xl font-semibold">Không thể tải trang</h1>
      <p className="mt-3 text-muted-foreground">Vui lòng thử lại sau ít phút.</p>
      <Button className="mt-6" onClick={() => startTransition(retry)}>Thử lại</Button>
    </main>
  );
}

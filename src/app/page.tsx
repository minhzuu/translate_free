import Link from "next/link";
import { AudioLines } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { AudioUploadWorkspace } from "@/components/upload/audio-upload-workspace";

export default function Home() {
  return (
    <div className="mx-auto min-h-dvh w-full max-w-6xl px-4 sm:px-8">
      <header className="flex h-16 items-center justify-between border-b">
        <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight">
          <AudioLines className="size-6 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          Audio Translator
        </Link>
        <div className="flex items-center gap-4">
          <span className="hidden text-xs text-muted-foreground sm:inline">Tiếng Anh → Tiếng Việt</span>
          <ThemeToggle />
        </div>
      </header>
      <main id="main-content" className="py-6 sm:py-8">
        <h1 className="sr-only">Audio và transcript Anh–Việt</h1>
        <AudioUploadWorkspace />
      </main>
    </div>
  );
}

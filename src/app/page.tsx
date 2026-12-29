import Link from "next/link";
import { AudioLines, ArrowUpRight } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { AudioUploadWorkspace } from "@/components/upload/audio-upload-workspace";

export default function Home() {
  return (
    <div className="mx-auto w-full max-w-5xl px-5 sm:px-10">
      <header className="flex items-center justify-between border-b py-6">
        <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight">
          <AudioLines className="size-6 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          Audio Translator
        </Link>
        <ThemeToggle />
      </header>
      <main id="main-content" className="py-10 sm:py-14">
        <p className="mb-4 text-xs font-semibold tracking-[0.18em] text-teal-700 uppercase dark:text-teal-400">English → Tiếng Việt</p>
        <h1 className="max-w-2xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">Bắt đầu từ một bài nghe.</h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground sm:text-base">Tải audio lên, nhận diện lời thoại tiếng Anh và nghe lại theo từng timestamp. Dùng trực tiếp trên trình duyệt, không cần cài đặt.</p>
        <div className="mt-10 border-t pt-8 sm:mt-12"><AudioUploadWorkspace /></div>
      </main>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t py-6 text-xs text-muted-foreground">
        <p>AI Audio Translator · Không gian luyện nghe dành cho bạn bè</p>
        <a href="/api/health" className="inline-flex min-h-10 items-center gap-1 underline underline-offset-4">Trạng thái website <ArrowUpRight aria-hidden="true" className="size-3" /></a>
      </footer>
    </div>
  );
}

import { ArrowDown, ArrowUpRight, AudioLines, Check, CircleDashed } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import Link from "next/link";

const steps = [
  { number: "01", title: "Tải audio", text: "Đưa bài nghe MP3, WAV hoặc M4A vào không gian học tập." },
  { number: "02", title: "Hiểu từng câu", text: "Đối chiếu lời thoại tiếng Anh và bản dịch tiếng Việt theo thời gian." },
  { number: "03", title: "Nghe theo nhịp của bạn", text: "Lặp đoạn, chỉnh phụ đề và lưu lại kết quả để ôn tập." },
];

export default function Home() {
  return (
    <div className="mx-auto w-full max-w-6xl px-6 sm:px-10">
      <header className="flex items-center justify-between border-b py-6">
        <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight">
          <AudioLines className="size-6 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          Audio Translator
        </Link>
        <ThemeToggle />
      </header>

      <main id="main-content" className="py-16 sm:py-24">
        <p className="mb-5 text-xs font-semibold tracking-[0.18em] text-teal-700 uppercase dark:text-teal-400">
          English → Tiếng Việt
        </p>
        <h1 className="max-w-3xl text-4xl leading-tight font-semibold tracking-tight sm:text-6xl">
          Nghe rõ hơn.<br />Hiểu sâu hơn.
        </h1>
        <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
          Một không gian luyện nghe với lời thoại và bản dịch song ngữ, giúp bạn học từ chính những bài nghe yêu thích.
        </p>
        <a href="#setup" className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-4">
          Xem trạng thái dự án <ArrowDown className="size-4" aria-hidden="true" />
        </a>

        <section aria-label="Quy trình dự kiến" className="mt-20 grid gap-8 border-t pt-8 sm:grid-cols-3">
          {steps.map((step) => (
            <article key={step.number}>
              <span className="font-mono text-xs text-muted-foreground">{step.number}</span>
              <h2 className="mt-4 text-lg font-semibold">{step.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.text}</p>
            </article>
          ))}
        </section>

        <section id="setup" aria-labelledby="setup-title" className="mt-16 scroll-mt-8 rounded-2xl border bg-muted/40 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 id="setup-title" className="text-lg font-semibold">Nền tảng đã sẵn sàng</h2>
            <span className="rounded-full border px-3 py-1 text-xs text-muted-foreground">Đang phát triển · Phase 1</span>
          </div>
          <ul className="mt-6 space-y-4 text-sm">
            <li className="flex items-start gap-3"><Check className="size-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />Next.js, TypeScript, Tailwind CSS và shadcn/ui.</li>
            <li className="flex items-start gap-3"><Check className="size-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />Khung service Cloudinary và Cloudflare ở phía server.</li>
            <li className="flex items-start gap-3"><Check className="size-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />Kết nối nhận diện tiếng nói và dịch Anh–Việt đã được kiểm tra.</li>
            <li className="flex items-start gap-3"><Check className="size-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />Dùng trên trình duyệt, không cần đăng nhập hoặc cài đặt.</li>
            <li className="flex items-start gap-3 text-muted-foreground"><CircleDashed className="size-4 shrink-0" aria-hidden="true" />Upload, nhận diện lời thoại và dịch audio sẽ được triển khai ở các bước tiếp theo.</li>
          </ul>
          <a href="/api/health" className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline underline-offset-4">
            Kiểm tra website <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </section>
      </main>

      <footer className="border-t py-6 text-xs text-muted-foreground">
        AI Audio Translator · Không gian luyện nghe cá nhân
      </footer>
    </div>
  );
}

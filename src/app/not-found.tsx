import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-24">
      <h1 className="text-2xl font-semibold">Không tìm thấy trang</h1>
      <Link href="/" className="mt-6 inline-block underline underline-offset-4">Về trang chủ</Link>
    </main>
  );
}

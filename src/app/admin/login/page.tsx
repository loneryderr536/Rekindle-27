import type { Metadata } from "next";
import { AdminLoginForm } from "@/components/AdminLoginForm";
import { PageIntro } from "@/components/landing/BrandPage";

export const metadata: Metadata = { title: "Admin sign in", robots: { index: false } };

export default async function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  const { denied, next } = await searchParams;
  return (
    <main className="o26-wrap flex w-full flex-wrap items-start gap-[clamp(28px,4vw,64px)] px-6 pb-[clamp(56px,7vw,104px)] pt-[clamp(40px,6vw,88px)]">
      <div className="min-w-0 flex-[1_1_380px]">
        <PageIntro eyebrow="ONE·26 · Admin" title="Admin sign in" />
      </div>
      <section className="o26-card min-w-0 flex-[1_1_380px] p-[clamp(22px,3vw,36px)]">
        <p className="mb-5 mt-0 text-sm text-muted">Box office and admin staff: sign in to reach the dashboard.</p>
        <AdminLoginForm portal="admin" denied={denied === "1"} home={next === "payments" ? "/admin/payments" : "/admin"} />
      </section>
    </main>
  );
}

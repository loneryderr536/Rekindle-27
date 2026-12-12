import type { Metadata } from "next";
import { AdminLoginForm } from "@/components/AdminLoginForm";
import { PageIntro } from "@/components/landing/BrandPage";
import { StaffBar } from "@/components/StaffBar";
import "../../admin/admin.css";

export const metadata: Metadata = { title: "Gate scanner sign in", robots: { index: false } };

export default async function ScanLoginPage({ searchParams }: PageProps<"/scan/login">) {
  const { denied } = await searchParams;
  return (
    <div id="o26-root" className="flex flex-1 flex-col">
      <div className="o26-glass" aria-hidden="true" />
      <StaffBar title="Gate scanner" />
      <main className="relative z-10 flex flex-1 flex-col">
        <div className="o26-wrap flex w-full flex-wrap items-start gap-[clamp(28px,4vw,64px)] px-6 pb-[clamp(56px,7vw,104px)] pt-[clamp(40px,6vw,88px)]">
          <div className="min-w-0 flex-[1_1_380px]">
            <PageIntro eyebrow="ONE·26 · Gate" title="Scanner sign in" />
          </div>
          <section className="o26-card min-w-0 flex-[1_1_380px] p-[clamp(22px,3vw,36px)]">
            <p className="mb-5 mt-0 text-sm text-muted">Volunteers at the entrance: sign in to open the ticket scanner.</p>
            <AdminLoginForm portal="scanner" denied={denied === "1"} />
          </section>
        </div>
      </main>
    </div>
  );
}

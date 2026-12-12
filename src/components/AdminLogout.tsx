"use client";

export function AdminLogout({ to = "/admin/login" }: { to?: string }) {
  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => undefined);
    // Full page load so the shared /admin layout drops the admin nav.
    window.location.assign(to);
  }
  return (
    <button type="button" className="o26-hlink" onClick={logout}>
      Log out
    </button>
  );
}

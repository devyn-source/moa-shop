import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import plates from "@/lib/plates.generated.json";

export function AuthShell({ children, mode }: { children: ReactNode; mode: "sign-in" | "sign-up" | "welcome" }) {
  return (
    <main className="account-entry">
      <div className="account-composition">
        <figure className="account-studio" aria-hidden="true">
          <Image src={`/plates/heavyweight-hoodie/${plates["heavyweight-hoodie"].card}`} alt="" width={1600} height={2000} sizes="(max-width: 900px) 1px, 50vw" priority />
        </figure>
        <section className="account-form-panel" aria-label={mode === "sign-in" ? "Sign in" : mode === "welcome" ? "Your account is ready" : "Create an account"}>
          <div className="account-form-inner">
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}

export function AuthUnavailable() {
  return <div className="account-unavailable" role="status"><h2>Sign in is down</h2><p>Account access is temporarily unavailable. You can still browse and design.</p><Link className="account-cta" href="/shop">See the styles</Link></div>;
}

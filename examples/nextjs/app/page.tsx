import { CallButton } from "browsercall/react";

export default function Home() {
  return (
    <main className="home">
      <h1>Asha Rao, freelance designer</h1>
      <p>This is an example site. The button below is all it adds for calls.</p>
      <CallButton turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY} />
    </main>
  );
}

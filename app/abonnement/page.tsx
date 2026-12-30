import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "../components/Container";
import { SITE } from "../lib/site";
import { Simulateur } from "./Simulateur";

export const metadata: Metadata = {
  title: "Abonnement ongles",
  description:
    "Abonnement chez Manon Jeanpert, prothésiste ongulaire à Lyon 6 : une séance par mois, semi-permanent à 63 € ou remplissage gel à 91 € par mois. Simulez votre prix avec vos options.",
  alternates: { canonical: "/abonnement/" },
};

const AVANTAGES = [
  { titre: "10 % sur le reste", texte: "Remise sur les produits et les prestations en plus de votre abonnement." },
  { titre: "1 mois offert", texte: "Pour chaque amie parrainée qui s'abonne à son tour." },
  { titre: "Une séance à offrir", texte: "Pas disponible ce mois-ci ? Vous pouvez céder votre séance à une proche." },
];

const CONDITIONS = [
  "Engagement ferme de 12 mois, prélèvement automatique chaque mois.",
  "Une séance par mois : une séance non prise dans le mois est perdue.",
  "Un rendez-vous peut être reporté jusqu'à 5 semaines après le précédent.",
  "Annulation au moins 36 heures à l'avance, sinon la séance est comptée.",
];

export default function AbonnementPage() {
  return (
    <>
      <header className="border-b border-[var(--color-line)] bg-[var(--color-bg)]">
        <Container className="flex h-16 items-center justify-between">
          <Link href="/" className="font-serif text-lg text-[var(--color-ink)]">
            {SITE.name}
          </Link>
          <a
            href={`tel:${SITE.phoneE164}`}
            className="text-sm text-[var(--color-ink)]/75 hover:text-[var(--color-ink)]"
          >
            {SITE.phone}
          </a>
        </Container>
      </header>
      <main className="pb-24 pt-10 md:pt-14">
        <Container>
          <p className="text-xs uppercase tracking-[0.25em] text-[var(--color-accent)]">Abonnement</p>
          <h1 className="mt-3 max-w-2xl font-serif text-4xl leading-tight text-[var(--color-ink)] md:text-5xl">
            Composez votre abonnement
          </h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-[var(--color-ink-soft)]">
            Une séance par mois, 12 mois, 12 paiements. Choisissez votre formule, ajoutez vos
            options : le prix par mois s&apos;affiche tout de suite.
          </p>

          <Simulateur />

          <section aria-labelledby="titre-avantages" className="mt-20">
            <h2 id="titre-avantages" className="font-serif text-3xl text-[var(--color-ink)]">
              Vos avantages d&apos;abonnée
            </h2>
            <div className="mt-6 grid gap-6 md:grid-cols-3">
              {AVANTAGES.map((a) => (
                <div key={a.titre} className="border-t border-[var(--color-line)] pt-5">
                  <h3 className="font-serif text-xl text-[var(--color-ink)]">{a.titre}</h3>
                  <p className="mt-2 leading-relaxed text-[var(--color-ink-soft)]">{a.texte}</p>
                </div>
              ))}
            </div>
          </section>

          <section
            aria-labelledby="titre-conditions"
            className="mt-14 rounded-2xl border border-[var(--color-line)] bg-[var(--color-bg-soft)] p-7"
          >
            <h2 id="titre-conditions" className="font-serif text-2xl text-[var(--color-ink)]">
              Bon à savoir
            </h2>
            <ul className="mt-4 list-disc space-y-2.5 pl-5 leading-relaxed text-[var(--color-ink-soft)]">
              {CONDITIONS.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        </Container>
      </main>
      <footer className="border-t border-[var(--color-line)] py-6 text-xs text-[var(--color-ink)]/55">
        <Container className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/confidentialite/" className="hover:text-[var(--color-ink)]">
            Confidentialité
          </Link>
          <Link href="/mentions-legales/" className="hover:text-[var(--color-ink)]">
            Mentions légales
          </Link>
        </Container>
      </footer>
    </>
  );
}

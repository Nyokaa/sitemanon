import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "../components/Container";
import { SITE } from "../lib/site";

export const metadata: Metadata = {
  title: "Conditions de réservation",
  description:
    "Conditions de réservation en ligne chez Manon Jeanpert, prothésiste ongulaire à Lyon 6 : paiement au studio, report et annulation.",
  alternates: { canonical: "/conditions-reservation/" },
};

// Les regles affichees ici sont celles de la page /reserver/ : aucun
// paiement en ligne, reglement au studio, report gratuit jusqu'a 48 h avant.
// Toute modification doit etre faite aux deux endroits.
export default function ConditionsReservation() {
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
        <Container className="max-w-3xl">
          <p className="text-xs uppercase tracking-[0.25em] text-[var(--color-accent)]">
            Réservation en ligne
          </p>
          <h1 className="mt-3 font-serif text-4xl leading-tight text-[var(--color-ink)] md:text-5xl">
            Conditions de réservation
          </h1>

          <div className="mt-10 space-y-8 text-[var(--color-ink-soft)]">
            <section>
              <h2 className="font-serif text-2xl text-[var(--color-ink)]">Paiement</h2>
              <p className="mt-2 leading-relaxed">
                La réservation en ligne est gratuite et confirmée tout de suite :
                rien n&apos;est payé en ligne. La prestation se règle au studio,
                le jour du rendez-vous, en espèces ou par carte.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-[var(--color-ink)]">Report</h2>
              <p className="mt-2 leading-relaxed">
                Vous pouvez décaler votre rendez-vous gratuitement jusqu&apos;à
                48 h avant, en contactant Manon par téléphone ou sur WhatsApp au{" "}
                <a href={`tel:${SITE.phoneE164}`} className="underline underline-offset-4">
                  {SITE.phone}
                </a>
                . Le report ne se fait pas en ligne pour l&apos;instant.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-[var(--color-ink)]">Annulation</h2>
              <p className="mt-2 leading-relaxed">
                Si vous ne pouvez pas venir, prévenez Manon au moins 48 h avant :
                le créneau pourra être proposé à une autre cliente.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-[var(--color-ink)]">Studio</h2>
              <p className="mt-2 leading-relaxed">
                {SITE.name}, prothésiste ongulaire
                <br />
                {SITE.address.street}, {SITE.address.postalCode} {SITE.address.city}
              </p>
            </section>

            <p>
              <Link href="/reserver/" className="underline underline-offset-4">
                Retour à la réservation
              </Link>
            </p>
          </div>
        </Container>
      </main>
    </>
  );
}

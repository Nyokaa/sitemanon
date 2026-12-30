"use client";

import { useState } from "react";
import { BookingButton } from "../components/BookingButton";
import { calculer, FORMULES, INCLUS, OPTIONS } from "./offre";

const coche = (
  <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 7.5l2.5 2.5L11 4.5" />
  </svg>
);

const carte = (actif: boolean) =>
  `rounded-2xl border text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
    actif
      ? "border-[var(--color-ink)] bg-[var(--color-bg-soft)]"
      : "border-[var(--color-line)] hover:border-[var(--color-ink)]/50"
  }`;

export function Simulateur() {
  const [formule, setFormule] = useState("remplissage");
  const [options, setOptions] = useState<string[]>([]);
  const { total, lignes } = calculer(formule, options);

  const basculer = (id: string) =>
    setOptions((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  return (
    <div className="mt-12 flex flex-col gap-10 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-12">
        <section aria-labelledby="titre-formule">
          <h2 id="titre-formule" className="font-serif text-2xl text-[var(--color-ink)]">
            1. Votre formule
          </h2>
          <p className="mt-1 text-sm text-[var(--color-muted)]">Une séance chaque mois.</p>
          <div role="radiogroup" aria-labelledby="titre-formule" className="mt-5 grid gap-3 sm:grid-cols-2">
            {FORMULES.map((f) => {
              const actif = formule === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={actif}
                  onClick={() => setFormule(f.id)}
                  className={`${carte(actif)} flex flex-col gap-3 p-5`}
                >
                  <span className="flex items-center gap-3">
                    <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--color-ink)]">
                      {actif && <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-ink)]" />}
                    </span>
                    <span className="text-lg font-medium text-[var(--color-ink)]">{f.nom}</span>
                  </span>
                  <span className="font-serif text-3xl text-[var(--color-ink)]">
                    {f.prixMois} € <span className="font-sans text-sm text-[var(--color-muted)]">par mois</span>
                  </span>
                </button>
              );
            })}
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--color-ink-soft)]">
            {INCLUS.map((t) => (
              <li key={t} className="flex items-center gap-2">
                <span className="text-[var(--color-accent)]">{coche}</span>
                {t}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="titre-options">
          <h2 id="titre-options" className="font-serif text-2xl text-[var(--color-ink)]">
            2. Vos options <span className="font-sans text-base text-[var(--color-muted)]">(facultatif)</span>
          </h2>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            Ajoutez ce que vous voulez à votre séance, pour un petit supplément chaque mois.
          </p>
          <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {OPTIONS.map((o) => {
              const actif = options.includes(o.id);
              return (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={actif}
                  onClick={() => basculer(o.id)}
                  className={`${carte(actif)} flex min-h-11 items-center gap-3.5 px-4 py-3.5`}
                >
                  <span
                    aria-hidden
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-[1.5px] border-[var(--color-ink)] text-[var(--color-bg-soft)] ${actif ? "bg-[var(--color-ink)]" : ""}`}
                  >
                    {actif && coche}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-[var(--color-ink)]">{o.nom}</span>
                    <span className="mt-0.5 block text-xs text-[var(--color-muted)]">{o.frequence}</span>
                  </span>
                  <span className="whitespace-nowrap text-sm text-[var(--color-ink-soft)]">+{o.prixMois} €</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <aside
        aria-labelledby="titre-total"
        className="rounded-3xl bg-[var(--color-ink)] p-7 text-[var(--color-bg-soft)] lg:sticky lg:top-8 lg:w-[360px] lg:shrink-0"
      >
        <h2 id="titre-total" className="font-serif text-2xl">3. Votre abonnement</h2>
        <div aria-live="polite" className="mt-5">
          <p className="text-xs uppercase tracking-[0.14em] text-[var(--color-accent-soft)]">Par mois</p>
          <p className="mt-1.5 font-serif text-6xl leading-none">{total} €</p>
          <p className="mt-2.5 text-sm text-[var(--color-bg-soft)]/80">pendant 12 mois</p>
          <ul className="mt-5 flex flex-col gap-2.5 border-t border-white/15 pt-4 text-sm text-[var(--color-bg-soft)]/85">
            {lignes.map((l, i) => (
              <li key={l.nom} className="flex justify-between gap-3">
                <span>{l.nom}</span>
                <span className="whitespace-nowrap">{i === 0 ? "" : "+"}{l.prixMois} €</span>
              </li>
            ))}
          </ul>
        </div>
        <BookingButton variant="accent" size="lg" source="abonnement" className="mt-7 w-full">
          Réserver et en parler à Manon
        </BookingButton>
        <p className="mt-3.5 text-xs leading-relaxed text-[var(--color-bg-soft)]/70">
          Simulation indicative. Le contrat est signé au studio avec Manon.
        </p>
      </aside>
    </div>
  );
}

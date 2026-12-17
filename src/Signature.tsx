import React from 'react';
import { Heart, ShieldCheck, Sparkles, Languages } from 'lucide-react';

/** Author credit shown in the app (sidebar, page footer, Settings → À propos, printed reports). */
export const AUTHOR = 'Nader';
export const COPYRIGHT = '© 2026 Nader · Tous droits réservés.';

export function MadeWithLove({ className = '' }: { className?: string }) {
  return (
    <p className={'made-with-love ' + className}>
      <span>Fait avec amour</span>
      <Heart className="love-heart" size={14} fill="currentColor" aria-hidden="true" />
      <span>par</span> <b className="author-name">Nader</b>
    </p>
  );
}

export function AppSignature() {
  return (
    <footer className="app-signature">
      <MadeWithLove />
      <small>{COPYRIGHT}</small>
    </footer>
  );
}

export function AboutCard() {
  return (
    <section className="about-card" aria-labelledby="about-title">
      <div className="about-glow" aria-hidden="true" />
      <div className="about-mark"><Heart size={26} fill="currentColor" aria-hidden="true" /></div>
      <div className="about-body">
        <span className="about-eyebrow">À PROPOS</span>
        <h2 id="about-title">mes congés<span>.</span></h2>
        <p>Conçue et développée par Nader pour suivre simplement vos congés, vos jours fériés et vos repos compensatoires.</p>
        <div className="about-chips">
          <span><ShieldCheck size={13} aria-hidden="true" /> Vos données restent sur votre téléphone</span>
          <span><Sparkles size={13} aria-hidden="true" /> Sans publicité</span>
          <span data-no-translate><Languages size={13} aria-hidden="true" /> Français · العربية</span>
        </div>
        <MadeWithLove className="on-dark" />
        <small className="about-copyright">{COPYRIGHT}</small>
      </div>
    </section>
  );
}

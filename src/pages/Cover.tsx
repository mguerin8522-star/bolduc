import type { ReactNode } from 'react';
import { Link } from '../router.tsx';
import { useTitle } from '../ui.tsx';
import { LegalLinks } from './Legal.tsx';

/** Écrans sans compte : une étiquette posée sur un grand paquet. */
export function Cover({ title, paper = 0, children }: { title: string; paper?: number; children: ReactNode }) {
  useTitle(title);
  return (
    <main className={`cover paper paper-${paper}`}>
      <div className="card">
        <p className="brand"><Link to="/">Chut Cadeau</Link></p>
        <h1>{title}</h1>
        {children}
        <LegalLinks />
      </div>
    </main>
  );
}

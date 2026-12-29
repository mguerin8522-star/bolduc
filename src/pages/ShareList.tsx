import { type Session, post, useAction } from '../api.ts';
import { de } from '../format.ts';
import { ConfirmButton, Problem, ShareLink } from '../ui.tsx';

/** Le lien qui ouvre une liste sans compte : la mienne, ou celle d'un enfant dont je m'occupe. */
export function ShareList({ token, me, child }: { token: string | null; me: Session['me']; child?: { id: string; name: string } }) {
  const { run, busy, error } = useAction();
  const change = (on: boolean) => post('/share', { pour: child?.id, on });
  const whose = child ? `la liste ${de(child.name)}` : 'ta liste';
  return (
    <section>
      <h2>Envoyer {whose} par un lien</h2>
      {token ? (
        <>
          <p>Toute personne qui a ce lien voit les idées et peut en réserver. {child ? '' : 'Toi, tu ne sauras rien des réservations.'}</p>
          <ShareLink url={`${location.origin}/liste/${token}`} message={child ? `Voici les idées de cadeaux ${de(child.name)}.` : `Voici mes idées de cadeaux. ${me.name}`} />
          <div className="row-actions start">
            <ConfirmButton label="Changer le lien" title="Changer ce lien ?" confirm="Changer le lien" action={async () => { await run(() => change(true)); }}>
              L'ancien ne marchera plus : il faudra envoyer le nouveau. Ce qui avait pu être réservé par l'ancien redevient libre. Les groupes ne changent pas.
            </ConfirmButton>
            <ConfirmButton label="Fermer le lien" title="Fermer ce lien ?" confirm="Fermer le lien" action={async () => { await run(() => change(false)); }}>
              Plus personne ne pourra ouvrir {whose} par ce lien. Ce qui avait pu être réservé par lui redevient libre. Les groupes ne changent pas.
            </ConfirmButton>
          </div>
        </>
      ) : (
        <>
          <p>Pour des grands-parents ou un proche de passage : ils voient les idées et peuvent en réserver, sans créer de compte. Celles que tu gardes pour certains groupes n'y sont pas.</p>
          <button type="button" className="plain" disabled={busy} onClick={() => void run(() => change(true))}>Créer un lien</button>
        </>
      )}
      <Problem>{error}</Problem>
    </section>
  );
}

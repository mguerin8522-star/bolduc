export type Mail = { to: string; subject: string; text: string };
export type SendMail = (mail: Mail) => Promise<void>;

type EmailBinding = { send(message: { to: string; from: { email: string; name: string }; replyTo?: string; subject: string; text: string; html: string }): Promise<unknown> };

const escape = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** Le même texte, un peu mis en forme. Aucune image ni lien caché : rien qui permette de suivre la lecture. */
function toHtml(text: string) {
  const blocks = text.split('\n\n').map((block) => (/^\d{3} \d{3}$/.test(block)
    ? `<p style="font-size:30px;font-weight:700;letter-spacing:4px;margin:24px 0">${block}</p>`
    : `<p style="margin:0 0 16px">${escape(block).replace(/https:\/\/[^\s&]+/g, (url) => `<a href="${url}" style="color:#17223b">${url}</a>`).replace(/\n/g, '<br>')}</p>`));
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#edf1f5"><div style="max-width:480px;margin:0 auto;padding:28px;background:#fff;border-radius:14px;color:#17223b;font:16px/1.5 system-ui,sans-serif"><p style="margin:0 0 20px;font-size:20px;font-weight:700">Chut Cadeau</p>${blocks.join('')}</div></body></html>`;
}

/**
 * Par Cloudflare en ligne ; `testUrl` sert aux essais, sur une machine qui n'envoie pas de vrais e-mails.
 * undefined tant que rien n'est réglé : les inscriptions restent alors fermées.
 */
export function createMailer(binding: EmailBinding | undefined, from: string | undefined, replyTo: string | undefined, testUrl?: string): SendMail | undefined {
  if (testUrl) {
    return async (mail) => {
      const response = await fetch(testUrl, { method: 'POST', body: JSON.stringify(mail) });
      if (!response.ok) throw new Error(`Envoi refusé : ${response.status}`);
    };
  }
  if (!binding || !from) return undefined;
  return async ({ to, subject, text }) => {
    await binding.send({ to, subject, text, html: toHtml(text), from: { email: from, name: 'Chut Cadeau' }, ...(replyTo ? { replyTo } : {}) });
  };
}

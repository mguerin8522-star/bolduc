/// <reference types="@cloudflare/workers-types" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nameFromLink, preview, publicUrl, readPage } from '../worker/preview.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
/** Un faux web : chaque adresse donne une réponse. */
function web(pages: Record<string, () => Response>) {
  const visited: string[] = [];
  const fake = (async (address: string) => {
    visited.push(address);
    return pages[address]?.() ?? new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  return { fake, visited };
}
const html = (body: string, type = 'text/html; charset=utf-8') => () => new Response(body, { headers: { 'content-type': type } });

test('seuls les sites publics sont lus', () => {
  for (const bad of ['http://localhost/', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'https://nas.local/', 'https://routeur/',
    'https://exemple.fr:8080/', 'ftp://exemple.fr/', 'file:///etc/passwd', 'https://moi:secret@exemple.fr/', 'javascript:alert(1)', '', null, 12]) {
    assert.equal(publicUrl(bad), null, String(bad));
  }
  assert.equal(publicUrl('https://www.exemple.fr/produit?id=1')?.hostname, 'www.exemple.fr');
});

test('une redirection vers une adresse interne est refusée', async () => {
  const { fake, visited } = web({ 'https://exemple.fr/': () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }) });
  assert.deepEqual(await preview('https://exemple.fr/', fake), { title: null, price: null, image: null });
  assert.deepEqual(visited, ['https://exemple.fr/']);
});

test('la fiche produit passe avant les balises de partage', async () => {
  const { fake } = web({
    'https://exemple.fr/p': () => new Response(null, { status: 301, headers: { location: '/produit' } }),
    'https://exemple.fr/produit': html(`<title>Boutique</title><meta property="og:title" content="Th&eacute;i&egrave;re | Boutique">
      <script type="application/ld+json">{"@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Théière  en fonte","image":["/t.jpg"],"offers":{"price":"1 249.50","priceCurrency":"EUR"}}]}</script>`),
    'https://exemple.fr/t.jpg': () => new Response(JPEG, { headers: { 'content-type': 'text/plain' } }),
  });
  assert.deepEqual(await preview('https://exemple.fr/p', fake), {
    title: 'Théière en fonte', price: '1249,50', image: `data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}`,
  });
});

test('sans fiche, les balises suffisent ; une autre monnaie est ignorée', () => {
  const read = (body: string) => readPage(body, 'https://exemple.fr/a/b');
  assert.deepEqual(read(`<meta content='Pull &amp; bonnet &#8217;hiver' property=og:title><meta property="og:image" content="//cdn.exemple.fr/x.png?a=1&amp;b=2"><meta property="product:price:amount" content="39,90"><meta property="product:price:currency" content="EUR">`),
    { title: 'Pull & bonnet ’hiver', price: '39,90', image: 'https://cdn.exemple.fr/x.png?a=1&b=2' });
  assert.equal(read('<meta property="product:price:amount" content="39.90"><meta property="product:price:currency" content="USD">').price, null);
  assert.equal(read('<title>Juste &lt;un&gt; titre</title>').title, 'Juste <un> titre');
  assert.deepEqual(read('<script type="application/ld+json">{ cassé "@type"</script>'), { title: null, price: null, image: null });
  assert.equal(read('<meta property="og:image" content="http://127.0.0.1/x.png">').image, null);
});

test("quand la boutique refuse, le nom vient de l'adresse", async () => {
  const names = [
    ['https://www.fnac.com/a16150906/Le-Petit-Prince-Manuel-Christine-Michaud', 'Le Petit Prince Manuel Christine Michaud'],
    ['https://www.cultura.com/p-the-little-prince-collector-s-edition-9780008589615.html', 'The little prince collector s edition'],
    ['https://www.decathlon.fr/p/sac-a-dos-de-randonnee-38l-mh500-bleu/352976/c188m8916236', 'Sac a dos de randonnee 38l mh500 bleu'],
    ['https://www.amazon.fr/Catan-Jeu-soci%C3%A9t%C3%A9/dp/B0CJ9Q1234/ref=sr_1_1?keywords=catan', 'Catan Jeu société'],
    ['https://www.amazon.fr/dp/2070612759', null], ['https://exemple.fr/', null], ['https://exemple.fr/%E0%A4%A', null],
  ] as const;
  for (const [link, name] of names) assert.equal(nameFromLink(new URL(link)), name, link);

  const refuse = (async () => new Response('non', { status: 403, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
  assert.deepEqual(await preview(names[2][0], refuse), { title: names[2][1], price: null, image: null, guessed: true });
  const robot = (async () => new Response('<title>Amazon.fr</title>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
  assert.deepEqual(await preview('https://www.amazon.fr/dp/2070612759', robot), { title: null, price: null, image: null });
  assert.equal((await preview(names[3][0], robot)).title, 'Catan Jeu société');
  for (const title of ['Robot de cuisine', '400 recettes', 'Erreur de casting', 'Un instant de bonheur']) assert.equal(readPage(`<title>${title}</title>`, 'https://exemple.fr/').title, title);
  for (const title of ['Just a moment...', '403 Forbidden', 'Error 404', 'Exemple']) assert.equal(readPage(`<title>${title}</title>`, 'https://exemple.fr/').title, null);
});

test('un refus, une page trop particulière ou une fausse image ne bloquent rien', async () => {
  const page = '<meta property="og:title" content="Vase"><meta property="og:image" content="https://exemple.fr/faux.jpg">';
  const { fake } = web({
    'https://exemple.fr/ok': html(page), 'https://exemple.fr/faux.jpg': () => new Response('<svg onload=alert(1)>', { headers: { 'content-type': 'image/jpeg' } }),
    'https://exemple.fr/pdf': html('x', 'application/pdf'), 'https://exemple.fr/non': () => new Response(page, { status: 403, headers: { 'content-type': 'text/html' } }),
    'https://exemple.fr/latin': () => new Response(new Uint8Array([...Buffer.from('<title>Caf\xe9</title>', 'latin1')]), { headers: { 'content-type': 'text/html; charset=ISO-8859-1' } }),
  });
  assert.deepEqual(await preview('https://exemple.fr/ok', fake), { title: 'Vase', price: null, image: null });
  for (const path of ['pdf', 'non', 'absent']) assert.equal((await preview(`https://exemple.fr/${path}`, fake)).title, null);
  assert.equal((await preview('https://exemple.fr/latin', fake)).title, 'Café');
});

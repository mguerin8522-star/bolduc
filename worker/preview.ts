import type { Preview } from '../shared/types.ts';

/**
 * Lit la page d'un produit pour en tirer un nom, un prix et une photo. Beaucoup de boutiques refusent :
 * dans ce cas on se contente du nom écrit dans l'adresse, et la personne complète à la main.
 */
const NOTHING: Preview = { title: null, price: null, image: null };
const AGENT = 'Mozilla/5.0 (compatible; ChutCadeau/1.0; link preview)';
const PAGE_BYTES = 2_000_000;
const IMAGE_BYTES = 5_000_000;

/** Uniquement des sites publics : jamais une adresse IP, un port particulier ni un nom de réseau local. */
export function publicUrl(value: unknown, base?: string): URL | null {
  if (typeof value !== 'string' || !value || value.length > 2000 || !URL.canParse(value, base)) return null;
  const url = new URL(value, base);
  const host = url.hostname.toLowerCase();
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) return null;
  if (!/^([a-z0-9_-]+\.)+[a-z][a-z0-9-]*[a-z0-9]\.?$/.test(host)) return null;
  if (/\.(local|localhost|internal|lan|home|corp|arpa|test|invalid|onion)\.?$/.test(host)) return null;
  return url;
}

/** Le titre d'un écran « Êtes-vous un robot ? », ou le seul nom de la boutique, n'est pas celui d'un produit. */
function isProductName(title: string, host: string) {
  const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const site = host.replace(/^www\./, '');
  return ![letters(site), letters(site.slice(0, site.lastIndexOf('.')))].includes(letters(title))
    && !/^(just a moment|un instant…|un instant\.\.\.|access denied|accès refusé|attention required|robot check|are you a robot|pardon our|captcha|(error|erreur) \d{3}|[45]0\d (error|erreur|forbidden|not found))/i.test(title);
}

/** « /p/sac-a-dos-38l-bleu/352976 » donne « Sac a dos 38l bleu ». */
export function nameFromLink(url: URL): string | null {
  let best: string[] = [];
  for (const part of url.pathname.split('/')) {
    let text = part;
    try { text = decodeURIComponent(part); } catch { /* Adresse mal écrite : on la prend telle quelle. */ }
    const words = text.replace(/\.(html?|aspx?|php)$/i, '').split(/[-_+\s]+/).filter(Boolean);
    // Les références du catalogue, au début ou à la fin.
    const isReference = (word = '') => /^\d{5,}$|^(?=.*\d{4})[a-z\d]{6,}$/i.test(word);
    while (words.length && (isReference(words.at(-1)) || /^p$/i.test(words.at(-1)!))) words.pop();
    while (words.length && (isReference(words[0]) || /^p$/i.test(words[0]))) words.shift();
    if (words.filter((word) => /\p{L}{2}/u.test(word)).length >= 2 && words.length > best.length) best = words;
  }
  const name = best.join(' ').slice(0, 120).trim();
  return name ? name[0].toUpperCase() + name.slice(1) : null;
}

/** Suit les redirections une à une, pour vérifier chaque adresse. */
async function open(start: URL, accept: string, web: typeof fetch) {
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    const response = await web(url.href, {
      headers: { 'User-Agent': AGENT, Accept: accept, 'Accept-Language': 'fr-FR,fr;q=0.9' },
      redirect: 'manual', signal: AbortSignal.timeout(6000),
    });
    const next = response.status >= 300 && response.status < 400 ? publicUrl(response.headers.get('location'), url.href) : null;
    if (!next) return response.ok ? { response, url } : null;
    await response.body?.cancel();
    url = next;
  }
  return null;
}

async function readUpTo(response: Response, max: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size > max) {
      await reader.cancel();
      break;
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return { bytes, whole: size <= max };
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à',
  acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', hellip: '…', reg: '®', trade: '™',
};
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (all, code: string) => {
    if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? all;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : all;
  });

function attributes(tag: string) {
  const found: Record<string, string> = {};
  for (const [, name, double, single, bare] of tag.matchAll(/([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    found[name.toLowerCase()] ??= decode(double ?? single ?? bare ?? '');
  }
  return found;
}

type Json = Record<string, any>;

/** La fiche produit que beaucoup de boutiques publient pour les moteurs de recherche. */
function findProduct(node: unknown, depth = 0): Json | null {
  if (!node || typeof node !== 'object' || depth > 5) return null;
  if (Array.isArray(node)) {
    for (const child of node.slice(0, 50)) {
      const product = findProduct(child, depth + 1);
      if (product) return product;
    }
    return null;
  }
  const object = node as Json;
  if ([object['@type']].flat().some((type) => type === 'Product' || type === 'ProductGroup')) return object;
  return findProduct(object['@graph'] ?? object.mainEntity, depth + 1);
}

const firstText = (value: unknown): string | null => {
  const one = Array.isArray(value) ? value[0] : value;
  if (typeof one === 'string') return one;
  return one && typeof one === 'object' ? firstText((one as Json).url ?? (one as Json).contentUrl) : null;
};

/** « 24,90 » ou « 24.90 » en euros. Une autre monnaie est ignorée plutôt que mal affichée. */
function euros(amount: unknown, currency: unknown) {
  if (typeof currency === 'string' && currency && currency.toUpperCase() !== 'EUR') return null;
  let text = String(amount ?? '').replace(/[^\d.,]/g, '');
  // Le dernier séparateur est celui des centimes, sauf s'il est suivi de trois chiffres.
  text = text.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
  const value = Number(text);
  return text && Number.isFinite(value) && value > 0 && value < 1_000_000 ? value.toFixed(2).replace(/\.00$/, '').replace('.', ',') : null;
}

export function readPage(html: string, base: string): Preview {
  const meta: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]{0,3000}>/gi)) {
    const { property, name, itemprop, content } = attributes(tag);
    const key = (property ?? name ?? itemprop)?.toLowerCase();
    if (key && content) meta[key] ??= content;
  }
  let product: Json | null = null;
  for (const [, , body] of html.matchAll(/<script\b([^>]{0,500})>([\s\S]*?)<\/script>/gi)) {
    if (product || !body.includes('"@type"')) continue;
    try { product = findProduct(JSON.parse(body)); } catch { /* Fiche mal formée : on se passe d'elle. */ }
  }
  const offer = [product?.offers].flat()[0] as Json | undefined;
  const specific = [offer?.priceSpecification].flat()[0] as Json | undefined;
  const title = firstText(product?.name) ?? meta['og:title'] ?? meta['twitter:title'] ?? html.match(/<title\b[^>]*>([^<]{1,500})/i)?.[1];
  const image = firstText(product?.image) ?? meta['og:image:secure_url'] ?? meta['og:image'] ?? meta['twitter:image'];
  const name = title ? decode(title).replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  return {
    title: name && isProductName(name, new URL(base).hostname) ? name : null,
    price: euros(offer?.price ?? offer?.lowPrice ?? specific?.price, offer?.priceCurrency ?? specific?.priceCurrency)
      ?? euros(meta['product:price:amount'] ?? meta['og:price:amount'] ?? meta.price, meta['product:price:currency'] ?? meta['og:price:currency'] ?? meta.pricecurrency),
    image: publicUrl(image && decode(image), base)?.href ?? null,
  };
}

/** Le vrai format, d'après les premiers octets : l'étiquette donnée par le site ne suffit pas. */
export function imageType(bytes: Uint8Array) {
  const text = String.fromCharCode(...bytes.slice(0, 12));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (text.startsWith('\x89PNG')) return 'image/png';
  if (text.startsWith('GIF8')) return 'image/gif';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'image/webp';
  if (/^ftypavi[fs]$/.test(text.slice(4))) return 'image/avif';
  return null;
}

function toBase64(bytes: Uint8Array) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/** `image` est renvoyée en « data: » : l'appareil la réduit avant de l'enregistrer, et la boutique ne voit pas qui regarde. */
export async function preview(address: unknown, web: typeof fetch): Promise<Preview> {
  const start = publicUrl(address);
  if (!start) return NOTHING;
  const found = await readProduct(start, web);
  if (found.title) return found;
  const title = nameFromLink(start);
  return title ? { ...found, title, guessed: true } : found;
}

async function readProduct(start: URL, web: typeof fetch): Promise<Preview> {
  try {
    const page = await open(start, 'text/html,application/xhtml+xml', web);
    if (!page || !/html/.test(page.response.headers.get('content-type') ?? '')) return NOTHING;
    const { bytes } = await readUpTo(page.response, PAGE_BYTES);
    const charset = page.response.headers.get('content-type')?.match(/charset="?([\w-]+)/i)?.[1]
      ?? new TextDecoder().decode(bytes.subarray(0, 2048)).match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8';
    let decoder: TextDecoder;
    try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
    const found = readPage(decoder.decode(bytes), page.url.href);
    return { ...found, image: found.image && (await readImage(new URL(found.image), web)) };
  } catch {
    return NOTHING;
  }
}

async function readImage(url: URL, web: typeof fetch) {
  try {
    const opened = await open(url, 'image/avif,image/webp,image/jpeg,image/png', web);
    if (!opened) return null;
    const { bytes, whole } = await readUpTo(opened.response, IMAGE_BYTES);
    const type = whole && imageType(bytes);
    return type ? `data:${type};base64,${toBase64(bytes)}` : null;
  } catch {
    return null;
  }
}

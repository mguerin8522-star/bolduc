/** Ce que Google Play appelle l'empreinte SHA-256 : 32 octets, séparés par des deux-points. */
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const PACKAGE = /^[a-z]\w*(\.[a-z]\w*)+$/i;

/**
 * Le fichier par lequel ce site reconnaît l'application Android comme la sienne. Sans lui, elle s'ouvre avec une barre de navigateur.
 * null tant que les deux réglages ne sont pas remplis et corrects.
 */
export function assetLinks(packageName = '', fingerprints = '') {
  const app = packageName.trim();
  const prints = fingerprints.toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (!app && !prints.length) return null;
  if (!PACKAGE.test(app) || !prints.length || !prints.every((print) => FINGERPRINT.test(print))) {
    console.error('ANDROID_PACKAGE ou ANDROID_FINGERPRINTS est incomplet ou mal écrit : l\'application Android n\'est pas reconnue.');
    return null;
  }
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: app, sha256_cert_fingerprints: prints },
  }];
}

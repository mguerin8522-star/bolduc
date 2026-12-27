/**
 * Cette branche est la version publique. Cloudflare construit parfois toutes les branches d'un dépôt pour chaque
 * application reliée, en imposant le nom de celle-ci : sans ce contrôle, la version publique pourrait remplacer
 * le site familial et rendre ses comptes inutilisables. On arrête donc la construction avant tout envoi.
 */
if (process.env.WRANGLER_CI_OVERRIDE_NAME === 'bolduc') {
  console.error("Arrêt volontaire : la version publique ne doit jamais être envoyée sur l'application familiale « bolduc ».");
  process.exit(1);
}

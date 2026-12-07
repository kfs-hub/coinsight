/**
 * Coinsight — Bank Statement Parser Engine (Compatibility Shim)
 *
 * The full modular engine now lives under ./statement-parser/index.js.
 * This shim preserves backward compatibility if any page includes
 * js/statement-parser.js directly via a classic <script> tag.
 */
(function () {
  if (typeof window !== 'undefined' && !window.StatementParser) {
    import('./statement-parser/index.js')
      .then((mod) => {
        if (!window.StatementParser && mod?.default) {
          window.StatementParser = mod.default;
        }
      })
      .catch((err) => {
        console.error('[Coinsight] Failed to load modular StatementParser:', err);
      });
  }
})();

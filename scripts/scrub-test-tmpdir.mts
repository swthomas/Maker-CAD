/** End-of-test hook: removes owned maker-npm-* only when wrapper marker+token match (Gauge r115 W6). */
import { removeOwnedNpmTmp } from './lib/npmTmp.mjs';
const r = removeOwnedNpmTmp();
if (!r.removed && process.env.MAKER_NPM_TMP) {
  // Refuse silently (do not delete). Log for diagnosis when someone points MAKER_NPM_TMP at a victim.
  console.error(`scrub-test-tmpdir: refused remove (${r.reason})`);
}

/**
 * Look (appearance library id, src/render/materials.ts) of an imported piece's material slot, used by EVERY display
 * mode of the 3D view and by the photoreal export. Order: the source's own hint (ext.appearance), then keyword rules
 * over the slot's text (catalog id, product id, name, species, finish, slot label, subkind, slot id; a metal slot's own
 * name / finish first), then a fallback
 * per kind (by the slot colour's lightness). Pure: no three.js, so node tests cover the mapping.
 */
import type { MaterialDef } from '../importFormat/types';
import type { MaterialExt } from '../importFormat/model';
import { APPEARANCES, DEFAULT_APPEARANCE } from './materials';

const lum = (hex?: string) => { if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return 0.5; const n = parseInt(hex.slice(1), 16); return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };

type Kind = 'wood' | 'stone' | 'metal' | 'leather' | 'fabric';
/** Keyword rules, first match wins within a kind. Patterns run on lower-cased text. */
export const LOOK_RULES: Record<Kind, [RegExp, string][]> = {
  wood: [
    [/\bply|plywood|baltic|birch|substrate|mdf|backer|sheet good/, 'plywood'],
    [/walnut|juglans/, 'walnut'],
    [/maple|acer\b/, 'maple'],
    [/cherry|prunus|mahogany|sapele/, 'cherry'],
    [/(quarter|\bqs\b|qs-|rift)[^|]*oak|oak[^|]*(quarter|\.qs|rift)|white-oak\.quarter/, 'white-oak-qs'],
    [/oak|quercus|hickory|carya|\bash\b|fraxinus|elm|beech|teak/, 'white-oak-flat'],
  ],
  stone: [
    [/calacatta/, 'marble-calacatta'],
    [/nero|marquina|black marble/, 'marble-nero'],
    [/carrara|volakas|statuario|white marble|bianco/, 'marble-carrara'],
    [/slate|soapstone|quartzite[ _.-]?dark|dark quartzite|basalt|absolute black/, 'slate'],
    // light (or unqualified) quartzite: soft linear grey clouds, not Carrara's wavy veins (dark quartzite is slate, above)
    [/quartzite(?![ _.-]?dark)/, 'quartzite-light'],
    [/limestone|travertine|antique-wood|teakwood|sandstone/, 'stone-limestone'],
    [/marble|onyx/, 'marble-carrara'],
  ],
  metal: [
    [/verde|verdigris|azul|aged_copper|aged copper green|cu-verde|cu-azul|factory-aged/, 'copper-verdigris'],
    [/cu-antique|cu-dark|cu-rustic|cu-flamed|copper[^|]*(antique|aged|patina|dark|rustic)|aged copper/, 'copper-aged'],
    [/copper|\bcu-|\bcu\b/, 'copper'],
    [/bronze/, 'bronze'],
    [/brass|gold/, 'brass'],
    [/powder/, 'steel-powder'],
    [/blackened|black|\biron\b|oil-black|dark steel/, 'steel-blackened'],
    [/stainless|brushed|pvd|silver|nickel|chrome|alumin|steel|ripple|mesh/, 'steel-brushed'],
  ],
  leather: [
    [/saddle|\btan\b|camel|caramel|honey/, 'leather-saddle-tan'],
    [/cognac|chestnut|whiskey|brown/, 'leather-cognac'],
    [/black|espresso|charcoal/, 'leather-black'],
  ],
  fabric: [
    [/charcoal|black|graphite|navy|slate/, 'fabric-charcoal'],
    [/linen|boucle|bouclé|cream|sand|oat|ivory|natural/, 'fabric-linen'],
  ],
};
/** Fallback per kind when no keyword matches (dark / light by the slot colour). */
export function fallbackLook(kind: Kind | 'other', color?: string): string {
  const l = lum(color), dark = l < 0.2;
  switch (kind) {
    case 'wood': return l < 0.3 ? 'walnut' : l > 0.62 ? 'maple' : 'white-oak-flat';
    case 'stone': return dark ? 'slate' : l > 0.75 ? 'marble-carrara' : 'stone-limestone';
    case 'metal': return dark ? 'steel-blackened' : 'steel-brushed';
    case 'leather': return dark ? 'leather-black' : l > 0.33 ? 'leather-saddle-tan' : 'leather-cognac';
    case 'fabric': return l < 0.35 ? 'fabric-charcoal' : 'fabric-linen';
    default: return DEFAULT_APPEARANCE;
  }
}

/** Which family a slot belongs to: 1.0 kind, refined by subkind / catalog prefix (upholstery → leather or fabric). */
export function lookKind(m: MaterialDef, x?: MaterialExt): Kind | 'other' {
  const cat = (x?.catalogId ?? '').toLowerCase(), sub = (x?.subkind ?? '').toLowerCase(), all = `${m.name} ${m.finish ?? ''} ${m.id}`.toLowerCase();
  if (/^leather:/.test(cat) || /leather/.test(sub)) return 'leather';
  if (/^fabric:/.test(cat) || /fabric|textile|cloth/.test(sub)) return 'fabric';
  if (m.kind === 'upholstery') return /leather|hide/.test(all) ? 'leather' : 'fabric';
  if (m.kind === 'wood' || m.kind === 'stone' || m.kind === 'metal') return m.kind;
  const p = cat.split(':')[0];
  if (p === 'wood' || p === 'stone' || p === 'metal') return p;
  if (/copper|brass|bronze|steel|metal/.test(all)) return 'metal';
  if (/marble|slate|stone|granite|quartz/.test(all)) return 'stone';
  if (/leather/.test(all)) return 'leather';
  return 'other';
}
/** The text the keyword rules look at (catalog / product id first: they are the most specific). */
export function lookText(m: MaterialDef, x?: MaterialExt): string {
  return [x?.catalogId, x?.vendor?.productId, m.name, m.species, m.finish, x?.slot, x?.subkind, m.id].filter(Boolean).join(' | ').toLowerCase();
}

export interface LookPick { id: string; why: string }
export function pickImportLook(m: MaterialDef | undefined, x?: MaterialExt): LookPick {
  if (x?.appearance && APPEARANCES.some((a) => a.id === x.appearance)) return { id: x.appearance, why: 'source appearance hint' };
  if (!m) return { id: DEFAULT_APPEARANCE, why: 'no material' };
  const kind = lookKind(m, x), s = lookText(m, x);
  // a metal slot's own name / finish wins over its catalog id: a slot renamed “Blackened steel · Black oxide” on a
  // copper catalog bar is steel (it was drawn and dumped as copper~tint=#2b2d30)
  if (kind === 'metal') { const own = [m.name, m.species, m.finish].filter(Boolean).join(' | ').toLowerCase(); for (const [re, id] of LOOK_RULES.metal) if (re.test(own)) return { id, why: `metal name keyword ${re.source.slice(0, 24)}` }; }
  if (kind !== 'other') for (const [re, id] of LOOK_RULES[kind]) if (re.test(s)) return { id, why: `${kind} keyword ${re.source.slice(0, 24)}` };
  return { id: fallbackLook(kind, m.color), why: `${kind} fallback` };
}
export function appearanceForImport(m: MaterialDef | undefined, x?: MaterialExt): string {
  return pickImportLook(m, x).id;
}

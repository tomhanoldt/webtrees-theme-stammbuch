/*
 * Kinship names per language, for relationship() in graph.js. graph.js works
 * out how two people are related as a description without words; this file
 * turns it into the name a speaker of the language would use. A language
 * without its own rules gets English.
 *
 * Descriptions (sex: 'M' | 'F' | other):
 *   { type: 'blood', u, d, sex, half }  u steps up to the common ancestor, d down
 *   { type: 'partner', sex, married }
 *   { type: 'parentInLaw' | 'siblingInLaw' | 'stepParent' | 'childInLaw', sex }
 *   { type: 'byMarriage', blood }       an uncle, aunt, nephew or niece by marriage
 *   { type: 'of', who, blood, label }   who (a partner) of a blood relative called label
 *   { type: 'partnersRelative', blood, who, label }  a blood relative of the partner (who) called label
 *   { type: 'married' }                 related by marriage, nothing shorter fits
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LupeKinship = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const pick = (sex, m, f, u) => (sex === 'M' ? m : sex === 'F' ? f : u);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  /* ---------- German ---------- */

  // n generations further: Ur..., from three on "3-fach Ur..."
  const ur = (n, w) => (n <= 0 ? cap(w) : n <= 2 ? 'Ur' + 'ur'.repeat(n - 1) + w : `${n}-fach Ur${w}`);

  const de = {
    blood({ u, d, sex, half }) {
      if (u === 0 && d === 0) return 'selbst';
      if (u === 0) return ur(d - 2, d === 1 ? pick(sex, 'sohn', 'tochter', 'kind') : pick(sex, 'enkel', 'enkelin', 'enkelkind'));
      if (d === 0) return ur(u - 2, u === 1 ? pick(sex, 'vater', 'mutter', 'elternteil') : pick(sex, 'großvater', 'großmutter', 'großelternteil'));
      if (u === 1 && d === 1) return half ? 'Halb' + pick(sex, 'bruder', 'schwester', 'geschwister') : pick(sex, 'Bruder', 'Schwester', 'Geschwister');
      if (d === 1) return ur(u - 3, u === 2 ? pick(sex, 'onkel', 'tante', 'onkel oder tante') : pick(sex, 'großonkel', 'großtante', 'großonkel oder großtante'));
      if (u === 1) return ur(d - 3, d === 2 ? pick(sex, 'neffe', 'nichte', 'neffe oder nichte') : pick(sex, 'großneffe', 'großnichte', 'großneffe oder großnichte'));
      const degree = Math.min(u, d) - 1, diff = u - d, n = Math.abs(diff);
      let name = pick(sex, 'Cousin', 'Cousine', 'Cousin oder Cousine') + (degree > 1 ? ` ${degree}. Grades` : '');
      if (diff) name += `, ${n === 1 ? 'eine' : n} Generation${n > 1 ? 'en' : ''} ${diff > 0 ? 'älter' : 'jünger'}`;
      return name;
    },
    partner: ({ sex, married }) => (married ? pick(sex, 'Ehemann', 'Ehefrau', 'Ehepartner') : pick(sex, 'Partner', 'Partnerin', 'Partner')),
    parentInLaw: ({ sex }) => pick(sex, 'Schwiegervater', 'Schwiegermutter', 'Schwiegerelternteil'),
    siblingInLaw: ({ sex }) => pick(sex, 'Schwager', 'Schwägerin', 'Schwager oder Schwägerin'),
    stepParent: ({ sex }) => pick(sex, 'Stiefvater', 'Stiefmutter', 'Stiefelternteil'),
    childInLaw: ({ sex }) => pick(sex, 'Schwiegersohn', 'Schwiegertochter', 'Schwiegerkind'),
    byMarriage({ blood }) { return `${this.blood(blood)} (angeheiratet)`; },
    of({ who, blood, label }) { return `${this.partner(who)} von ${this.blood(blood)} ${label}`; },
    partnersRelative({ blood, who, label }) { return `${this.blood(blood)} von ${this.partner(who)} ${label}`; },
    married: () => 'angeheiratet verwandt',
  };

  /* ---------- English ---------- */

  // n generations further: great-..., from three on "3× great-..."
  const great = (n, w) => cap(n <= 0 ? w : n <= 2 ? 'great-'.repeat(n) + w : `${n}× great-${w}`);
  const ORDINAL = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];

  const en = {
    blood({ u, d, sex, half }) {
      if (u === 0 && d === 0) return 'Self';
      if (u === 0) return great(d - 2, d === 1 ? pick(sex, 'son', 'daughter', 'child') : pick(sex, 'grandson', 'granddaughter', 'grandchild'));
      if (d === 0) return great(u - 2, u === 1 ? pick(sex, 'father', 'mother', 'parent') : pick(sex, 'grandfather', 'grandmother', 'grandparent'));
      if (u === 1 && d === 1) return cap((half ? 'half-' : '') + pick(sex, 'brother', 'sister', 'sibling'));
      if (d === 1) return great(u - 2, pick(sex, 'uncle', 'aunt', 'uncle or aunt'));
      if (u === 1) return great(d - 2, pick(sex, 'nephew', 'niece', 'nephew or niece'));
      const degree = Math.min(u, d) - 1, removed = Math.abs(u - d);
      let name = degree > 1 ? `${ORDINAL[degree] || `${degree}th`} cousin` : 'cousin';
      if (removed) name += `, ${removed === 1 ? 'once' : removed === 2 ? 'twice' : `${removed} times`} removed`;
      return cap(name);
    },
    partner: ({ sex, married }) => (married ? pick(sex, 'Husband', 'Wife', 'Spouse') : 'Partner'),
    parentInLaw: ({ sex }) => pick(sex, 'Father-in-law', 'Mother-in-law', 'Parent-in-law'),
    siblingInLaw: ({ sex }) => pick(sex, 'Brother-in-law', 'Sister-in-law', 'Sibling-in-law'),
    stepParent: ({ sex }) => pick(sex, 'Stepfather', 'Stepmother', 'Step-parent'),
    childInLaw: ({ sex }) => pick(sex, 'Son-in-law', 'Daughter-in-law', 'Child-in-law'),
    byMarriage({ blood }) { return `${this.blood(blood)} (by marriage)`; },
    of({ who, blood, label }) { return `${this.partner(who)} of ${this.blood(blood).toLowerCase()} ${label}`; },
    partnersRelative({ blood, who, label }) { return `${this.blood(blood)} of ${this.partner(who).toLowerCase()} ${label}`; },
    married: () => 'Related by marriage',
  };

  const LANGUAGES = { de, en };

  // The name for a description in a language ('de', 'en-GB', ...).
  function name(description, language) {
    const rules = LANGUAGES[String(language || '').slice(0, 2).toLowerCase()] || en;
    return rules[description.type](description);
  }

  // A relationship as "your ...": German needs dein or deine, after the person's sex.
  const YOURS = { de: (n, sex) => `${sex === 'F' ? 'deine' : 'dein'} ${n}`, en: n => `your ${n}` };
  function yours(nameOfRelation, sex, language) {
    return (YOURS[String(language || '').slice(0, 2).toLowerCase()] || YOURS.en)(nameOfRelation, sex);
  }

  return { name, yours };
});

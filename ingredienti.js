/* Lettura, scalatura e formattazione degli ingredienti (italiano).
   Funziona sia nel browser (window.Ingredienti) sia in Node (per i test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ingredienti = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- unità di misura ---------- */

  const ALIAS = {};
  const PLURALE = {};
  function unita(canonica, plurale, ...forme) {
    PLURALE[canonica] = plurale;
    [canonica, plurale, ...forme].forEach(f => (ALIAS[f] = canonica));
  }
  unita('g', 'g', 'gr', 'grammo', 'grammi');
  unita('kg', 'kg', 'chilo', 'chili', 'chilogrammo', 'chilogrammi');
  unita('ml', 'ml', 'millilitro', 'millilitri');
  unita('l', 'l', 'lt', 'litro', 'litri');
  unita('cl', 'cl', 'centilitro', 'centilitri');
  unita('dl', 'dl', 'decilitro', 'decilitri');
  unita('cucchiaio', 'cucchiai');
  unita('cucchiaino', 'cucchiaini');
  unita('tazza', 'tazze');
  unita('bicchiere', 'bicchieri');
  unita('spicchio', 'spicchi');
  unita('pizzico', 'pizzichi');
  unita('rametto', 'rametti');
  unita('foglia', 'foglie');
  unita('fetta', 'fette');
  unita('costa', 'coste');
  unita('bustina', 'bustine');
  unita('manciata', 'manciate');
  unita('ciuffo', 'ciuffi');
  unita('mazzetto', 'mazzetti');
  unita('goccia', 'gocce');
  unita('noce', 'noci');
  unita('barattolo', 'barattoli');
  unita('scatola', 'scatole');
  unita('lattina', 'lattine');
  unita('vasetto', 'vasetti');
  unita('confezione', 'confezioni');
  unita('panetto', 'panetti');
  unita('cubetto', 'cubetti');
  unita('bottiglia', 'bottiglie');
  unita('rotolo', 'rotoli');
  unita('filo', 'fili');
  unita('gambo', 'gambi');
  unita('pezzo', 'pezzi');
  unita('pezzetto', 'pezzetti');
  unita('stecca', 'stecche');
  unita('ciuffetto', 'ciuffetti');
  unita('cespo', 'cespi');
  unita('vaschetta', 'vaschette');
  unita('tazzina', 'tazzine');

  const METRICHE = new Set(['g', 'kg', 'ml', 'l', 'cl', 'dl']);
  // "2 noci" sono due noci, "1 noce di burro" è una quantità: serve il "di"
  const AMBIGUE = new Set(['noce']);

  const FRAZIONI = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8' };
  const NUMERI_PAROLA = { due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10 };

  const QB = /(^|[\s(,;])(q\.\s?b\.?|qb\.?|quanto basta|a piacere|a gusto|se necessario|se serve)(?=$|[\s),;.:])/i;
  const PER_USO = /\s+per\s+(?:friggere|ungere|cospargere|spolverare|spolverizzare|decorare|guarnire|servire|condire|spennellare|lucidare|la teglia|lo stampo|la padella|la pirofila|il condimento|la cottura|la superficie|il piano di lavoro).*$/i;

  /* ---------- lettura ---------- */

  function numero(testo) {
    return parseFloat(String(testo).replace(',', '.'));
  }

  function leggiNumero(s) {
    let m;
    // 1 1/2
    if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)(?!\d)\s*/))) {
      return { v: +m[1] + m[2] / m[3], rest: s.slice(m[0].length) };
    }
    // 1/2
    if ((m = s.match(/^(\d+)\/(\d+)(?!\d)\s*/))) {
      return { v: m[1] / m[2], rest: s.slice(m[0].length) };
    }
    // 2-3
    if ((m = s.match(/^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)(?![\d/])\s*/))) {
      return { v: numero(m[1]), max: numero(m[2]), rest: s.slice(m[0].length) };
    }
    // 1.000 (migliaia) — ma "1.250 kg" è un decimale
    if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+)(?![\d,])\s*/))) {
      const dopo = s.slice(m[0].length);
      if (!/^(kg|l|lt|litr|chil)/i.test(dopo)) {
        return { v: parseFloat(m[1].replace(/\./g, '')), rest: dopo };
      }
    }
    // 12 / 0,5 / 1.5
    if ((m = s.match(/^(\d+(?:[.,]\d+)?)\s*/))) {
      return { v: numero(m[1]), rest: s.slice(m[0].length) };
    }
    // un, una, mezzo, due...
    if ((m = s.match(/^(un|uno|una)(?:['’]|\s+)/i))) return { v: 1, rest: s.slice(m[0].length) };
    if ((m = s.match(/^(mezzo|mezza|mezzi|mezze)\s+/i))) return { v: 0.5, rest: s.slice(m[0].length) };
    if ((m = s.match(/^(due|tre|quattro|cinque|sei|sette|otto|nove|dieci)\s+/i))) {
      return { v: NUMERI_PAROLA[m[1].toLowerCase()], rest: s.slice(m[0].length) };
    }
    return null;
  }

  const N_CODA = '\\d+(?:[.,]\\d+)?(?:\\s+\\d+\\/\\d+|\\/\\d+|\\s*[-–—]\\s*\\d+(?:[.,]\\d+)?)?';
  const CODA = new RegExp('^(.*[^\\s\\d:,])\\s*[:,]?\\s+(' + N_CODA + ')\\s*(?:([a-zà-ÿ]+)\\.?(?:\\s+(.+))?)?$', 'i');
  const CODA_ZERI = new RegExp('^(.*\\b0{1,2}|.*\\btipo \\d)\\s*[:,]?\\s+(' + N_CODA + ')\\s*(?:([a-zà-ÿ]+)\\.?(?:\\s+(.+))?)?$', 'i');
  const MISURA_CODA = /^(?:piccol|grand|medi|abbondant|ras|colm|circa|inter|cubetti|fette)/i;

  // Nome prima e quantità dopo, come scrivono molti siti italiani.
  function leggiCoda(s) {
    const m = s.match(CODA_ZERI) || s.match(CODA);
    if (!m) return null;
    const [, nome, num, parola, resto] = m;
    if (/^0+$/.test(num) || (!parola && /\btipo$/i.test(nome))) return null; // "farina 00", "farina tipo 1"
    const n = leggiNumero(num);
    if (!n || !n.v) return null;
    let unit = null;
    let nota = '';
    if (parola) {
      unit = ALIAS[parola.toLowerCase()] || null;
      if (unit) nota = resto || '';
      else if (MISURA_CODA.test(parola)) nota = [parola, resto].filter(Boolean).join(' ');
      else return null;
    }
    nota = nota.replace(/^\((.*)\)$/, '$1').trim();
    return { nome, qty: n.v, qtyMax: n.max != null ? n.max : null, unit, nota: /^circa$/i.test(nota) ? '' : nota };
  }

  function parseLine(riga) {
    const raw = String(riga == null ? '' : riga).trim();
    if (!raw) return null;

    // Intestazione di gruppo: "Per la pasta:"
    if (/:\s*$/.test(raw) && !/^\d/.test(raw)) {
      return { raw, heading: raw.replace(/:\s*$/, '').trim() };
    }

    let s = raw
      .replace(/^[-–•*·]\s*/, '')
      .replace(/[½¼¾⅓⅔⅛]/g, m => ' ' + FRAZIONI[m] + ' ')
      .replace(/\s+/g, ' ')
      .replace(/^(?:circa|n[.°])\s*(?=\d)/i, '')
      .trim();

    let qb = false;
    if (QB.test(s)) {
      qb = true;
      s = s.replace(QB, '$1').replace(/\s+/g, ' ').trim();
    }

    let qty = null;
    let qtyMax = null;
    let unit = null;
    const note = [];
    let m;
    // Commenti dei blog: "[oppure …]", "+ 3 cucchiai", "da ridurre in bocconcini"
    s = s.replace(/\[([^\]]*)\]/g, (_, t) => { if (t.trim()) note.push(t.trim()); return ' '; });
    s = s.replace(/\s\+\s+(\S.*)$/, (_, t) => { note.push('più ' + t.trim()); return ''; });
    s = s.replace(/\s+(da\s+(?!montare\b)[a-zà-ÿ]+(?:are|ere|ire|urre)\b[^,(]*)/i, (_, t) => { note.push(t.trim()); return ' '; });
    s = s.replace(/\s+/g, ' ').trim() || raw;
    let rest = s;

    if ((m = rest.match(/^un\s+po['’]?\s+(?:di|d['’])\s*/i))) {
      qb = true;
      rest = rest.slice(m[0].length);
    } else if ((m = rest.match(/^(qualche|alcuni|alcune)\s+/i))) {
      qb = true;
      rest = rest.slice(m[0].length);
    } else {
      const n = leggiNumero(rest);
      if (n) {
        qty = n.v;
        qtyMax = n.max != null ? n.max : null;
        rest = n.rest;
      }
    }

    // Quantità in fondo alla riga: "Spaghetti 320 g", "Tuorli 6", "Aglio 1 spicchio", "Cipolle 1 piccola"
    if (qty === null && !qb) {
      const coda = leggiCoda(rest);
      if (coda) {
        qty = coda.qty;
        qtyMax = coda.qtyMax;
        unit = coda.unit;
        rest = coda.nome;
        if (coda.nota) note.push(coda.nota);
      }
    }

    if (qty !== null && unit === null) {
      const t = rest.match(/^([A-Za-zÀ-ÿ]+)\.?(?=\s|$|[,(])/);
      if (t) {
        const canon = ALIAS[t[1].toLowerCase()];
        if (canon) {
          const dopo = rest.slice(t[0].length).replace(/^\s+/, '');
          if (!(AMBIGUE.has(canon) && !/^(di|d['’])/i.test(dopo))) {
            unit = canon;
            rest = dopo;
            // "da 400 g" (formato della confezione)
            if ((m = rest.match(/^da\s+(\d+(?:[.,]\d+)?\s*(?:g|gr|kg|ml|l|cl|dl))\b\.?\s*/i))) {
              note.push('da ' + m[1].replace(/\s+/g, ' '));
              rest = rest.slice(m[0].length);
            }
            rest = rest.replace(/^circa\s+/i, '');
            // "da tavola", "raso", "abbondante"...
            rest = rest.replace(
              /^(?:(?:da\s+[a-zà-ÿ]+|rasi|raso|rasa|colmi|colmo|abbondanti?|scarsi|scarso)\s*)+/i,
              ''
            );
            rest = rest.replace(/^(?:di|d['’])\s*/i, '');
          }
        }
      }
    }

    // Parentesi e virgole diventano nota: "cipolla, tritata" -> nome + nota
    rest = rest.replace(/\(([^)]*)\)/g, (_, t) => {
      if (t.trim()) note.push(t.trim());
      return ' ';
    });
    const virgola = rest.indexOf(',');
    if (virgola >= 0) {
      const dopo = rest.slice(virgola + 1).trim();
      if (dopo) note.push(dopo);
      rest = rest.slice(0, virgola);
    }
    const per = rest.match(PER_USO);
    if (per) {
      note.unshift(per[0].trim());
      rest = rest.slice(0, per.index);
    }

    let nome = rest.replace(/\s+/g, ' ').trim().replace(/^(?:di|d['’])\s*/i, '');
    if (!nome) nome = raw;

    return {
      raw,
      qty,
      qtyMax,
      unit,
      name: nome,
      note: note.join(', '),
      qb,
    };
  }

  function parseText(testo) {
    const righe = Array.isArray(testo) ? testo : String(testo || '').split(/\r?\n/);
    return righe.map(parseLine).filter(Boolean);
  }

  /* ---------- formattazione ---------- */

  function converti(valore, u) {
    if (u === 'g' && valore >= 1000) return [valore / 1000, 'kg'];
    if (u === 'ml' && valore >= 1000) return [valore / 1000, 'l'];
    if (u === 'kg' && valore < 1) return [valore * 1000, 'g'];
    if (u === 'l' && valore < 1) return [valore * 1000, 'ml'];
    return [valore, u];
  }

  function arrotonda(valore, u) {
    if (u === 'g' || u === 'ml') {
      if (valore >= 100) return Math.round(valore / 5) * 5;
      if (valore >= 10) return Math.round(valore);
      return Math.round(valore * 10) / 10;
    }
    if (METRICHE.has(u)) return Math.round(valore * 100) / 100;
    return Math.max(0.25, Math.round(valore * 4) / 4);
  }

  function testoNumero(v, u) {
    if (METRICHE.has(u)) return String(v).replace('.', ',');
    let intero = Math.floor(v + 1e-9);
    let frazione = Math.round((v - intero) * 4);
    if (frazione === 4) {
      intero += 1;
      frazione = 0;
    }
    const glifo = ['', '¼', '½', '¾'][frazione];
    if (!glifo) return String(intero);
    return intero ? intero + ' ' + glifo : glifo;
  }

  function etichettaUnita(u, valore) {
    if (!u) return '';
    return valore > 1 ? PLURALE[u] : u;
  }

  function maiuscola(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  /* Restituisce { qty, name, note } già pronti da mostrare. */
  function format(item, fattore) {
    const f = fattore == null ? 1 : fattore;
    let qty = '';
    if (item.qty !== null && item.qty !== undefined) {
      const alto = (item.qtyMax != null ? item.qtyMax : item.qty) * f;
      const [altoConv, u] = converti(alto, item.unit);
      const k = alto ? altoConv / alto : 1;
      const a = arrotonda(item.qty * f * k, u);
      const b = item.qtyMax != null ? arrotonda(item.qtyMax * f * k, u) : null;
      let testo = testoNumero(a, u);
      if (b !== null && b !== a) testo += '–' + testoNumero(b, u);
      const ref = b !== null ? b : a;
      const et = etichettaUnita(u, ref);
      qty = et ? testo + ' ' + et : testo;
    } else if (item.qb) {
      qty = 'q.b.';
    }
    return { qty, name: maiuscola(item.name), note: item.note || '' };
  }

  return { parseLine, parseText, format, METRICHE };
});

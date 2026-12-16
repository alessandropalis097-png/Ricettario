/* Estrae una ricetta da una pagina web usando i dati strutturati (schema.org/Recipe).
   Funziona nel browser (window.Importa) e in Node (per i test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Importa = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- testo ---------- */

  const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', Egrave: 'È', hellip: '…' };

  function decodifica(s) {
    return String(s)
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
      .replace(/&([a-z0-9]+);/gi, (m, n) => (n in ENTITA ? ENTITA[n] : m));
  }
  function safeChar(n) {
    try { return String.fromCodePoint(n); } catch { return ''; }
  }

  // Toglie i tag e normalizza gli spazi.
  function pulisciTesto(s) {
    if (s == null) return '';
    return decodifica(String(s).replace(/<[^>]*>/g, ' '))
      .replace(/[\u00a0\u200b]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Come sopra, ma <br>, </p> e </li> diventano a capo.
  function aRighe(s) {
    return decodifica(
      String(s)
        .replace(/<\s*br\s*\/?>/gi, '\n')
        .replace(/<\/\s*(p|li|div|h\d)\s*>/gi, '\n')
        .replace(/<[^>]*>/g, ' ')
    )
      .split(/\r?\n/)
      .map((r) => r.replace(/[\u00a0\u200b]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }

  /* ---------- JSON-LD ---------- */

  function leggiBlocchiJsonLd(html) {
    const out = [];
    const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
    let m;
    while ((m = re.exec(html))) {
      let t = m[1].trim().replace(/^<!--/, '').replace(/-->$/, '').replace(/^\s*\/\/\s*<!\[CDATA\[|\/\/\s*\]\]>\s*$/g, '').trim();
      if (!t) continue;
      let dati;
      try {
        dati = JSON.parse(t);
      } catch {
        try {
          // a capo e tabulazioni dentro le stringhe
          dati = JSON.parse(t.replace(/[\u0000-\u001f]+/g, ' '));
        } catch {
          continue;
        }
      }
      out.push(dati);
    }
    return out;
  }

  function eRicetta(nodo) {
    if (!nodo || typeof nodo !== 'object') return false;
    const t = nodo['@type'];
    const tipi = Array.isArray(t) ? t : [t];
    return tipi.some((x) => typeof x === 'string' && /(^|[/#:])Recipe$/i.test(x));
  }

  function cercaRicetta(nodo, visti = new Set(), profondita = 0) {
    if (!nodo || typeof nodo !== 'object' || visti.has(nodo) || profondita > 8) return null;
    visti.add(nodo);
    if (Array.isArray(nodo)) {
      for (const n of nodo) {
        const r = cercaRicetta(n, visti, profondita + 1);
        if (r) return r;
      }
      return null;
    }
    if (eRicetta(nodo)) return nodo;
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
      if (nodo[k]) {
        const r = cercaRicetta(nodo[k], visti, profondita + 1);
        if (r) return r;
      }
    }
    return null;
  }

  /* ---------- campi ---------- */

  function testoDa(v) {
    if (v == null) return '';
    if (typeof v === 'string' || typeof v === 'number') return pulisciTesto(v);
    if (Array.isArray(v)) return v.map(testoDa).filter(Boolean).join(' ');
    if (typeof v === 'object') return testoDa(v.name || v.text || '');
    return '';
  }

  function elencoIngredienti(v) {
    if (v == null) return [];
    const lista = Array.isArray(v) ? v : String(v).split(/\r?\n/);
    return lista.map(testoDa).filter(Boolean);
  }

  function passaggi(v, profondita = 0) {
    if (v == null || profondita > 5) return [];
    if (typeof v === 'string') return aRighe(v);
    if (Array.isArray(v)) return v.flatMap((x) => passaggi(x, profondita + 1));
    if (typeof v === 'object') {
      const t = v['@type'];
      const tipi = Array.isArray(t) ? t : [t];
      if (tipi.includes('HowToSection') || (v.itemListElement && !v.text)) {
        return passaggi(v.itemListElement, profondita + 1);
      }
      const testo = v.text != null ? v.text : v.name;
      return testo != null ? aRighe(String(testo)) : [];
    }
    return [];
  }

  // PT1H30M, P0DT45M, "45 min"
  function minuti(v) {
    if (v == null) return null;
    if (typeof v === 'number') return v > 0 ? Math.round(v) : null;
    const s = String(v).trim();
    let m = s.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
    if (m && (m[1] || m[2] || m[3] || m[4])) {
      return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) + Math.round((+m[4] || 0) / 60) || null;
    }
    m = s.match(/^(\d+)\s*(?:min|minuti|m)\b/i);
    if (m) return +m[1];
    return null;
  }

  function persone(v) {
    if (v == null) return null;
    const lista = Array.isArray(v) ? v : [v];
    for (const x of lista) {
      const m = String(testoDa(x)).match(/\d+/);
      if (m) {
        const n = parseInt(m[0], 10);
        if (n >= 1 && n <= 99) return n;
      }
    }
    return null;
  }

  function immagine(v) {
    if (!v) return null;
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) {
      for (const x of v) {
        const r = immagine(x);
        if (r) return r;
      }
      return null;
    }
    if (typeof v === 'object') return immagine(v.url || v.contentUrl || v['@id']);
    return null;
  }

  function categoria(r) {
    const grezzo = [r.recipeCategory, r.keywords, r.recipeCuisine]
      .map((x) => (Array.isArray(x) ? x.join(' ') : String(x || '')))
      .join(' ')
      .toLowerCase();
    const regole = [
      ['Antipasti', /antipast|aperitiv|stuzzich|finger food/],
      ['Primi', /\bprim[oi]\b|primo piatto|pasta|risott|zupp|minestr/],
      ['Secondi', /second[io]|piatto unico|carne|pesce/],
      ['Contorni', /contorn|insalat/],
      ['Dolci', /dolc|dessert|torta|biscott|pasticcer/],
    ];
    for (const [nome, re] of regole) if (re.test(grezzo)) return nome;
    return 'Altro';
  }

  function metaContent(html, proprieta) {
    const re = new RegExp(
      '<meta\\b[^>]*(?:property|name)\\s*=\\s*["\']' + proprieta + '["\'][^>]*content\\s*=\\s*["\']([^"\']*)["\']',
      'i'
    );
    const m = html.match(re);
    return m ? pulisciTesto(m[1]) : '';
  }

  function assoluto(u, base) {
    if (!u) return null;
    try {
      const url = new URL(u, base);
      return /^https?:$/.test(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  /* ---------- API ---------- */

  /* Restituisce { ok: true, ricetta } oppure { ok: false, motivo, dettaglio } */
  function estrai(html, urlPagina) {
    if (typeof html !== 'string' || html.length < 50) {
      return { ok: false, motivo: 'vuota', dettaglio: 'La pagina scaricata è vuota.' };
    }
    const blocchi = leggiBlocchiJsonLd(html);
    let nodo = null;
    for (const b of blocchi) {
      nodo = cercaRicetta(b);
      if (nodo) break;
    }
    if (!nodo) {
      return {
        ok: false,
        motivo: 'nessuna-ricetta',
        dettaglio: 'In questa pagina non ho trovato una ricetta leggibile.',
      };
    }

    const titolo = testoDa(nodo.name) || metaContent(html, 'og:title');
    const ingredienti = elencoIngredienti(nodo.recipeIngredient || nodo.ingredients);
    const steps = passaggi(nodo.recipeInstructions);

    if (!ingredienti.length && !steps.length) {
      return { ok: false, motivo: 'incompleta', dettaglio: 'La ricetta è presente ma senza ingredienti né passaggi.' };
    }
    if (!ingredienti.length) {
      return { ok: false, motivo: 'senza-ingredienti', dettaglio: 'La pagina non riporta gli ingredienti in modo leggibile.' };
    }
    if (!steps.length) {
      return { ok: false, motivo: 'senza-passaggi', dettaglio: 'La pagina non riporta i passaggi in modo leggibile.' };
    }

    const tot = minuti(nodo.totalTime);
    const somma = (minuti(nodo.prepTime) || 0) + (minuti(nodo.cookTime) || 0);
    const tempo = tot || somma || null;

    return {
      ok: true,
      ricetta: {
        titolo: titolo || 'Ricetta senza titolo',
        categoria: categoria(nodo),
        tempo: tempo && tempo <= 5999 ? tempo : null,
        porzioni: persone(nodo.recipeYield),
        ingredienti,
        passaggi: steps,
        note: '',
        fonte: assoluto(urlPagina, urlPagina) || '',
        foto: assoluto(immagine(nodo.image) || metaContent(html, 'og:image'), urlPagina),
      },
    };
  }

  return { estrai, minuti, persone, pulisciTesto };
});

/* Ricettario — tappa 1: ricettario, scheda ricetta, inserimento manuale, stampa, backup.
   I dati restano sul dispositivo (IndexedDB). Nessun server, nessun account. */
(() => {
  'use strict';

  const I = window.Ingredienti;
  const $ = (sel, root = document) => root.querySelector(sel);

  const CATEGORIE = [
    { nome: 'Antipasti', emoji: '🥗' },
    { nome: 'Primi', emoji: '🍝' },
    { nome: 'Secondi', emoji: '🥩' },
    { nome: 'Contorni', emoji: '🥕' },
    { nome: 'Dolci', emoji: '🍰' },
    { nome: 'Altro', emoji: '🍽️' },
  ];
  const emojiDi = (cat) => (CATEGORIE.find((c) => c.nome === cat) || CATEGORIE[CATEGORIE.length - 1]).emoji;

  const view = $('#view');
  const tabs = $('#tabs');
  const toastEl = $('#toast');

  let ricette = [];
  const ui = { q: '', cat: 'Tutte', sort: 'recenti', scroll: 0, bozza: null, adatta4: true, link: '' };

  /* ---------- utilità ---------- */

  // Crea elementi DOM senza mai interpretare testo come HTML (sicuro anche con contenuti copiati dal web).
  function h(tag, attrs, ...figli) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'value') el.value = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const f of figli.flat()) {
      if (f === null || f === undefined || f === false) continue;
      el.append(f.nodeType ? f : document.createTextNode(String(f)));
    }
    return el;
  }

  const uid = () =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const LS = {
    get(k) {
      try { return localStorage.getItem(k); } catch { return null; }
    },
    set(k, v) {
      try { localStorage.setItem(k, v); } catch { /* ignora */ }
    },
  };

  function dominio(u) {
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; }
  }

  function normalizzaUrl(s) {
    s = String(s || '').trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[^\s/]+\.[^\s/]+/.test(s)) s = 'https://' + s;
    if (!/^https?:\/\//i.test(s)) return null;
    try { return new URL(s).href; } catch { return null; }
  }

  function fotoSicura(u) {
    if (typeof u !== 'string') return null;
    if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(u)) return u;
    if (/^https:\/\//i.test(u)) return u;
    return null;
  }

  function fmtTempo(min) {
    if (!min) return '';
    if (min < 60) return min + ' min';
    const o = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${o} h ${m} min` : `${o} h`;
  }

  const righe = (t) => String(t || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const senzaNumero = (s) => s.replace(/^\s*(?:\d+\s*[.)]|[-•*])\s+/, '');

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function autoAltezza(ta) {
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 2 + 'px';
  }

  /* ---------- archivio (IndexedDB) ---------- */

  const DB_NOME = 'ricettario';
  const STORE = 'ricette';
  let dbPromessa = null;

  function apriDB() {
    if (!dbPromessa) {
      dbPromessa = new Promise((ok, ko) => {
        const rq = indexedDB.open(DB_NOME, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'id' });
        rq.onsuccess = () => ok(rq.result);
        rq.onerror = () => ko(rq.error);
      });
    }
    return dbPromessa;
  }

  function tx(modo, fn) {
    return apriDB().then(
      (db) =>
        new Promise((ok, ko) => {
          const t = db.transaction(STORE, modo);
          let esito;
          const rq = fn(t.objectStore(STORE));
          if (rq) rq.onsuccess = () => (esito = rq.result);
          t.oncomplete = () => ok(esito);
          t.onerror = () => ko(t.error);
          t.onabort = () => ko(t.error);
        })
    );
  }

  const dbTutte = () => tx('readonly', (s) => s.getAll());
  const dbSalva = (r) => tx('readwrite', (s) => s.put(r));
  const dbSalvaMolte = (lista) => tx('readwrite', (s) => { lista.forEach((r) => s.put(r)); });
  const dbElimina = (id) => tx('readwrite', (s) => s.delete(id));
  const dbSvuota = () => tx('readwrite', (s) => s.clear());

  async function ricarica() {
    ricette = (await dbTutte()) || [];
  }

  /* ---------- ricette: forma dei dati ---------- */

  function pulisci(g) {
    if (!g || typeof g !== 'object') return null;
    const titolo = String(g.titolo || '').trim().slice(0, 200);
    if (!titolo) return null;
    const elenco = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 300) : []);
    const intero = (v, min, max) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n >= min && n <= max ? n : null;
    };
    return {
      id: String(g.id || uid()),
      titolo,
      categoria: CATEGORIE.some((c) => c.nome === g.categoria) ? g.categoria : 'Altro',
      valutazione: intero(g.valutazione, 0, 5) || 0,
      tempo: intero(g.tempo, 1, 5999),
      porzioni: intero(g.porzioni, 1, 99) || 4,
      ingredienti: elenco(g.ingredienti),
      passaggi: elenco(g.passaggi),
      note: String(g.note || '').slice(0, 5000),
      fonte: normalizzaUrl(g.fonte) || '',
      foto: fotoSicura(g.foto),
      creata: Number(g.creata) || Date.now(),
      modificata: Number(g.modificata) || Date.now(),
    };
  }

  /* ---------- componenti ---------- */

  function stelle(valore, onScegli) {
    const box = h('div', {
      class: 'stars' + (onScegli ? '' : ' ro'),
      role: onScegli ? 'group' : 'img',
      'aria-label': valore ? `Valutazione: ${valore} su 5` : 'Non ancora valutata',
    });
    for (let i = 1; i <= 5; i++) {
      const acceso = i <= valore;
      box.append(
        onScegli
          ? h('button', {
              type: 'button',
              class: acceso ? 'on' : '',
              'aria-label': i === 1 ? '1 stella' : `${i} stelle`,
              onclick: () => onScegli(i === valore ? 0 : i),
            }, '★')
          : h('span', { class: acceso ? 'on' : '' }, '★')
      );
    }
    return box;
  }

  function righeIngredienti(testi, fattore) {
    return I.parseText(testi).map((it) => {
      if (it.heading) return h('li', { class: 'head' }, it.heading);
      const f = I.format(it, fattore);
      return h(
        'li',
        null,
        h('span', { class: 'q' }, f.qty),
        h('span', { class: 'n' }, f.name, f.note ? h('em', null, ', ' + f.note) : null)
      );
    });
  }

  /* ---------- vista: elenco ---------- */

  function filtra() {
    const q = ui.q.trim().toLowerCase();
    const l = ricette.filter(
      (r) => (ui.cat === 'Tutte' || r.categoria === ui.cat) && (!q || r.titolo.toLowerCase().includes(q))
    );
    const az = (a, b) => a.titolo.localeCompare(b.titolo, 'it');
    if (ui.sort === 'valutazione') l.sort((a, b) => b.valutazione - a.valutazione || az(a, b));
    else if (ui.sort === 'veloci') l.sort((a, b) => (a.tempo || 1e9) - (b.tempo || 1e9) || az(a, b));
    else if (ui.sort === 'az') l.sort(az);
    else l.sort((a, b) => b.creata - a.creata);
    return l;
  }

  function serveBackup() {
    if (ricette.length < 3) return false;
    const ultimo = LS.get('ricettario.backup');
    const rimanda = Number(LS.get('ricettario.rimanda') || 0);
    if (Date.now() < rimanda) return false;
    return !ultimo || Date.now() - new Date(ultimo).getTime() > 30 * 864e5;
  }

  function vistaElenco() {
    const radice = h('div');
    const tot = ricette.length;
    radice.append(
      h(
        'header',
        { class: 'pagehead' },
        h('h1', { class: 'page-title' }, 'Ricettario'),
        h('p', { class: 'sub' }, tot === 0 ? 'Le tue ricette, tutte in un posto.' : tot === 1 ? '1 ricetta' : `${tot} ricette`)
      )
    );

    if (tot === 0) {
      radice.append(
        h(
          'div',
          { class: 'vuoto' },
          h('p', null, 'Non hai ancora nessuna ricetta. Importane una da un link, scrivila a mano oppure prova con una di esempio.'),
          h('a', { class: 'btn primary', href: '#/new' }, 'Aggiungi ricetta'),
          h('button', { class: 'btn', type: 'button', onclick: aggiungiEsempio }, 'Ricetta di esempio')
        )
      );
      return radice;
    }

    if (serveBackup()) {
      const box = h(
        'div',
        { class: 'avviso' },
        h('p', null, 'I tuoi dati sono solo su questo dispositivo. Conviene fare un backup.'),
        h('a', { class: 'btn', href: '#/settings' }, 'Vai al backup'),
        h('button', {
          class: 'btn',
          type: 'button',
          onclick: () => {
            LS.set('ricettario.rimanda', String(Date.now() + 7 * 864e5));
            box.remove();
          },
        }, 'Più tardi')
      );
      radice.append(box);
    }

    radice.append(
      h('input', {
        type: 'search',
        class: 'input',
        placeholder: 'Cerca per titolo',
        'aria-label': 'Cerca ricette per titolo',
        autocomplete: 'off',
        value: ui.q,
        oninput: (e) => {
          ui.q = e.target.value;
          disegna();
        },
      })
    );

    const chipEls = [];
    const scegliCat = (nome) => {
      ui.cat = nome;
      chipEls.forEach(([n, el]) => {
        el.classList.toggle('on', n === nome);
        el.setAttribute('aria-pressed', String(n === nome));
      });
      disegna();
    };
    const chips = h('div', { class: 'chips' });
    ['Tutte', ...CATEGORIE.map((c) => c.nome)].forEach((nome) => {
      const el = h('button', {
        type: 'button',
        class: 'chip' + (ui.cat === nome ? ' on' : ''),
        'aria-pressed': String(ui.cat === nome),
        onclick: () => scegliCat(nome),
      }, nome);
      chipEls.push([nome, el]);
      chips.append(el);
    });
    radice.append(chips);

    const conta = h('span', { class: 'muted' });
    const ordine = h(
      'select',
      {
        class: 'plain',
        'aria-label': 'Ordina per',
        onchange: (e) => {
          ui.sort = e.target.value;
          disegna();
        },
      },
      [
        ['recenti', 'Più recenti'],
        ['valutazione', 'Valutazione'],
        ['veloci', 'Più veloci'],
        ['az', 'A–Z'],
      ].map(([v, t]) => h('option', { value: v, selected: ui.sort === v }, t))
    );
    radice.append(h('div', { class: 'listbar' }, conta, ordine));

    const lista = h('div', { class: 'list' });
    radice.append(lista);

    function disegna() {
      const l = filtra();
      conta.textContent = l.length === 1 ? '1 ricetta' : `${l.length} ricette`;
      if (!l.length) {
        lista.replaceChildren(h('p', { class: 'muted' }, 'Nessuna ricetta trovata.'));
        return;
      }
      lista.replaceChildren(...l.map(scheda));
    }
    disegna();
    return radice;
  }

  function scheda(r) {
    const meta = [r.categoria, fmtTempo(r.tempo)].filter(Boolean).join(' · ');
    return h(
      'a',
      { class: 'card', href: '#/r/' + encodeURIComponent(r.id) },
      h('div', { class: 'thumb' }, r.foto ? h('img', { src: r.foto, alt: '', loading: 'lazy' }) : emojiDi(r.categoria)),
      h(
        'div',
        { class: 'cbody' },
        h('div', { class: 'ctitle' }, r.titolo),
        h('div', { class: 'cmeta' }, meta),
        r.valutazione ? stelle(r.valutazione) : null
      )
    );
  }

  /* ---------- vista: scheda ricetta ---------- */

  function nonTrovata() {
    return h(
      'div',
      { class: 'vuoto' },
      h('p', null, 'Ricetta non trovata.'),
      h('a', { class: 'btn primary', href: '#/' }, 'Torna al ricettario')
    );
  }

  function vistaRicetta(id) {
    const r = ricette.find((x) => x.id === id);
    if (!r) return nonTrovata();
    document.title = r.titolo;

    let persone = r.porzioni;
    const radice = h('article');
    radice.append(h('a', { class: 'back noprint', href: '#/' }, '‹ Ricettario'));
    if (r.foto) radice.append(h('img', { class: 'hero', src: r.foto, alt: '' }));
    radice.append(h('h1', { class: 'title' }, r.titolo));

    const boxStelle = h('span');
    const disegnaStelle = () =>
      boxStelle.replaceChildren(
        stelle(r.valutazione, async (v) => {
          r.valutazione = v;
          r.modificata = Date.now();
          await dbSalva(r);
          disegnaStelle();
        })
      );
    disegnaStelle();

    radice.append(
      h('div', { class: 'meta' }, h('span', { class: 'tag' }, r.categoria), r.tempo ? h('span', null, fmtTempo(r.tempo)) : null, boxStelle)
    );

    // ingredienti con numero di persone
    const nPers = h('span', { class: 'n', 'aria-live': 'polite' });
    const nota = h('span', { class: 'muted small' });
    const elenco = h('ul', { class: 'ingr' });
    const disegna = () => {
      nPers.textContent = String(persone);
      nota.textContent = persone !== r.porzioni ? `Ricetta originale per ${r.porzioni}` : '';
      elenco.replaceChildren(...righeIngredienti(r.ingredienti, persone / r.porzioni));
    };
    const cambia = (d) => {
      persone = Math.min(99, Math.max(1, persone + d));
      disegna();
    };

    const colIngr = h('section', null, h('h2', { class: 'sec' }, 'Ingredienti'));
    colIngr.append(
      h(
        'div',
        { class: 'persone' },
        h('span', { class: 'muted' }, 'Per'),
        h(
          'div',
          { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': 'Meno persone', onclick: () => cambia(-1) }, '−'),
          nPers,
          h('button', { type: 'button', 'aria-label': 'Più persone', onclick: () => cambia(1) }, '+')
        ),
        h('span', { class: 'muted' }, 'persone'),
        nota
      )
    );
    if (r.ingredienti.length) colIngr.append(elenco);
    else colIngr.append(h('p', { class: 'muted' }, 'Nessun ingrediente inserito.'));
    disegna();

    const colPassi = h('section', null, h('h2', { class: 'sec' }, 'Preparazione'));
    if (r.passaggi.length) colPassi.append(h('ol', { class: 'steps' }, r.passaggi.map((p) => h('li', null, h('p', null, p)))));
    else colPassi.append(h('p', { class: 'muted' }, 'Nessun passaggio inserito.'));

    radice.append(h('div', { class: 'recipe-body' }, colIngr, colPassi));

    if (r.note) radice.append(h('h2', { class: 'sec' }, 'Note'), h('p', { class: 'note-testo' }, r.note));

    if (r.fonte) {
      radice.append(
        h(
          'p',
          { class: 'fonte' },
          'Fonte: ',
          h('a', { href: r.fonte, target: '_blank', rel: 'noopener noreferrer' }, dominio(r.fonte)),
          h('span', { class: 'print-only' }, ' — ' + r.fonte)
        )
      );
    }

    radice.append(
      h(
        'div',
        { class: 'actions noprint' },
        h('a', { class: 'btn', href: '#/edit/' + encodeURIComponent(r.id) }, 'Modifica'),
        h('button', {
          class: 'btn',
          type: 'button',
          onclick: () => {
            try { window.print(); } catch { toast('Stampa non disponibile qui'); }
          },
        }, 'Stampa'),
        h('button', {
          class: 'btn danger',
          type: 'button',
          onclick: async () => {
            if (!confirm(`Eliminare «${r.titolo}»? Non si può annullare.`)) return;
            await dbElimina(r.id);
            await ricarica();
            location.hash = '#/';
            toast('Ricetta eliminata');
          },
        }, 'Elimina')
      )
    );
    return radice;
  }

  /* ---------- vista: modulo (nuova / modifica) ---------- */

  function ridimensiona(file, max = 1000, qualita = 0.78) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', qualita));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        ko(new Error('immagine non valida'));
      };
      img.src = url;
    });
  }

  /* ---------- importazione da link ---------- */

  // Il browser non può leggere direttamente altri siti: la pagina passa da un servizio di appoggio.
  const PROXY_PUBBLICI = [
    (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
    (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
  ];

  function elencoProxy() {
    const lista = [];
    const mio = (LS.get('ricettario.proxy') || '').trim();
    if (/^https:\/\//i.test(mio)) lista.push((u) => mio + (mio.includes('?') ? '&' : '?') + 'url=' + encodeURIComponent(u));
    return lista.concat(PROXY_PUBBLICI);
  }

  async function scaricaVia(creaUrl, url, tipo, ms) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(creaUrl(url), { signal: ctrl.signal });
      if (!res.ok) throw new Error('http ' + res.status);
      return tipo === 'blob' ? await res.blob() : await res.text();
    } finally {
      clearTimeout(t);
    }
  }

  // Prova i servizi uno dopo l'altro finché uno restituisce una ricetta leggibile.
  async function leggiRicettaDaLink(url) {
    let scaricata = false;
    let ultimo = null;
    for (const crea of elencoProxy()) {
      try {
        const html = await scaricaVia(crea, url, 'text', 15000);
        scaricata = true;
        const esito = window.Importa.estrai(html, url);
        if (esito.ok) return esito;
        ultimo = esito;
      } catch {
        /* prossimo servizio */
      }
    }
    if (scaricata && ultimo) return ultimo;
    return {
      ok: false,
      motivo: 'rete',
      dettaglio: navigator.onLine === false
        ? 'Sei offline: per importare una ricetta serve la connessione.'
        : 'Non riesco a scaricare la pagina. Può essere un problema di connessione o il sito blocca gli accessi automatici.',
    };
  }

  async function scaricaFoto(url) {
    for (const crea of elencoProxy()) {
      try {
        const blob = await scaricaVia(crea, url, 'blob', 12000);
        if (!blob || !/^image\//.test(blob.type)) continue;
        return await ridimensiona(blob);
      } catch {
        /* prossimo servizio */
      }
    }
    return null;
  }

  // Riscrive gli ingredienti per un altro numero di persone (una riga resta com'è se non ha quantità).
  function adattaDosi(righeIngr, da, a) {
    if (!da || da === a) return righeIngr;
    const f = a / da;
    return righeIngr.map((riga) => {
      const it = I.parseLine(riga);
      if (!it || it.heading || it.qty === null) return riga;
      const x = I.format(it, f);
      const testo = x.qty ? `${x.qty} ${x.name}` : x.name;
      return x.note ? `${testo}, ${x.note}` : testo;
    });
  }

  function boxImporta() {
    const box = h('div', { class: 'importa' });
    const avvisi = ui.bozza && ui.bozza.avvisi ? ui.bozza.avvisi : [];
    if (ui.bozza && ui.bozza.avvisi) {
      box.append(h('div', { class: 'avviso' }, h('p', null, 'Ricetta importata: controlla e poi salva.'), avvisi.map((a) => h('p', { class: 'muted small' }, a))));
    }

    const link = h('input', {
      id: 'link-ricetta', class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off',
      placeholder: 'Incolla il link della ricetta', value: ui.link, enterkeyhint: 'go',
      oninput: (e) => { ui.link = e.target.value; },
    });
    const stato = h('p', { class: 'hint', role: 'status' });
    const btn = h('button', { class: 'btn primary block', type: 'button' }, 'Importa');
    const adatta = h('input', {
      id: 'adatta4', type: 'checkbox', checked: ui.adatta4 ? true : null,
      onchange: (e) => { ui.adatta4 = e.target.checked; },
    });

    async function vai() {
      const url = normalizzaUrl(link.value);
      if (!url) {
        stato.textContent = 'Incolla un link che inizia con http o https.';
        link.focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Importo…';
      stato.textContent = 'Scarico la pagina, può servire qualche secondo.';
      const esito = await leggiRicettaDaLink(url);
      if (!esito.ok) {
        btn.disabled = false;
        btn.textContent = 'Importa';
        stato.textContent = esito.motivo === 'rete'
          ? esito.dettaglio
          : esito.dettaglio + ' Prova con un’altra fonte per la stessa ricetta, oppure inseriscila a mano qui sotto.';
        return;
      }
      const x = esito.ricetta;
      const nuovi = [];
      if (ricette.some((r) => r.fonte === x.fonte)) nuovi.push('Nel ricettario hai già una ricetta con questo link.');
      if (x.porzioni && x.porzioni !== 4 && ui.adatta4) {
        x.ingredienti = adattaDosi(x.ingredienti, x.porzioni, 4);
        nuovi.push(`Dosi adattate da ${x.porzioni} a 4 persone: controlla gli arrotondamenti.`);
        x.porzioni = 4;
      } else if (!x.porzioni) {
        x.porzioni = 4;
        nuovi.push('La pagina non indica per quante persone è la ricetta: ho messo 4, controlla.');
      }
      if (x.foto) {
        stato.textContent = 'Scarico la foto…';
        const dati = await scaricaFoto(x.foto);
        if (dati) x.foto = dati;
        else nuovi.push('Non sono riuscito a salvare la foto: usa il suo link originale oppure sceglila tu.');
      }
      x.avvisi = nuovi;
      ui.bozza = x;
      ui.link = '';
      route();
    }

    btn.addEventListener('click', vai);
    link.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); vai(); } });

    box.append(
      h('label', { class: 'field', for: 'link-ricetta' },
        h('span', { class: 'lbl' }, 'Importa da un link'),
        link),
      h('label', { class: 'check', for: 'adatta4' }, adatta, h('span', null, 'Adatta le dosi a 4 persone')),
      btn,
      stato,
      h('p', { class: 'sep muted small' }, 'Oppure inserisci la ricetta a mano')
    );
    return box;
  }

  function vistaModulo(id) {
    const esistente = id ? ricette.find((x) => x.id === id) : null;
    if (id && !esistente) return nonTrovata();
    const r = esistente || ui.bozza || {
      titolo: '', categoria: 'Primi', tempo: null, porzioni: 4, ingredienti: [], passaggi: [], note: '', fonte: '', foto: null,
    };
    let foto = r.foto;

    const radice = h('div');
    radice.append(
      h('header', { class: 'pagehead' }, h('h1', { class: 'page-title' }, esistente ? 'Modifica ricetta' : 'Nuova ricetta'))
    );
    if (!esistente) radice.append(boxImporta());

    const titolo = h('input', { class: 'input', type: 'text', value: r.titolo, maxlength: '200', autocomplete: 'off', enterkeyhint: 'next' });
    const categoria = h(
      'select',
      { class: 'input' },
      CATEGORIE.map((c) => h('option', { value: c.nome, selected: c.nome === r.categoria }, c.nome))
    );
    const tempo = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: '1', max: '5999', placeholder: 'es. 30', value: r.tempo || '' });
    const porzioni = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: '1', max: '99', value: r.porzioni });
    const ingredienti = h('textarea', {
      class: 'input',
      rows: '6',
      placeholder: '320 g spaghetti\n6 tuorli\nsale q.b.',
    }, r.ingredienti.join('\n'));
    const passaggi = h('textarea', {
      class: 'input',
      rows: '6',
      placeholder: 'Un passaggio per riga.\nLa numerazione viene aggiunta in automatico.',
    }, r.passaggi.join('\n'));
    const note = h('textarea', { class: 'input', rows: '3', placeholder: 'Consigli, varianti, a chi è piaciuta…' }, r.note);
    const fonte = h('input', { class: 'input', type: 'url', inputmode: 'url', placeholder: 'https://…', autocapitalize: 'off', value: r.fonte });

    // foto
    const anteprima = h('div', { class: 'foto-prev' });
    const btnRimuovi = h('button', {
      class: 'btn', type: 'button',
      onclick: () => { foto = null; disegnaFoto(); },
    }, 'Rimuovi');
    const inputFile = h('input', {
      type: 'file',
      accept: 'image/*',
      onchange: async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          foto = await ridimensiona(f);
          disegnaFoto();
        } catch {
          toast('Non riesco a leggere questa immagine');
        }
        e.target.value = '';
      },
    });
    function disegnaFoto() {
      anteprima.replaceChildren(foto ? h('img', { src: foto, alt: 'Anteprima foto' }) : 'Nessuna');
      btnRimuovi.hidden = !foto;
    }
    disegnaFoto();

    // come sono stati letti gli ingredienti
    const lettura = h('ul', { class: 'parse' });
    const aggiornaLettura = () => {
      const voci = I.parseText(righe(ingredienti.value));
      lettura.replaceChildren(
        ...voci.map((it) => {
          if (it.heading) return h('li', null, h('span', { class: 'ph' }, '▸ ' + it.heading));
          const f = I.format(it, 1);
          return h(
            'li',
            null,
            h('span', { class: 'pq' + (f.qty ? '' : ' no') }, f.qty || 'senza quantità'),
            h('span', null, f.name + (f.note ? ' — ' + f.note : ''))
          );
        })
      );
      if (!voci.length) lettura.replaceChildren(h('li', { class: 'muted' }, 'Scrivi qualche ingrediente per vedere l’anteprima.'));
    };

    ingredienti.addEventListener('input', () => { autoAltezza(ingredienti); aggiornaLettura(); });
    passaggi.addEventListener('input', () => autoAltezza(passaggi));
    note.addEventListener('input', () => autoAltezza(note));

    const campo = (etichetta, el, suggerimento) =>
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, etichetta), el, suggerimento ? h('p', { class: 'hint' }, suggerimento) : null);

    radice.append(
      campo('Titolo', titolo),
      h('div', { class: 'two' }, campo('Categoria', categoria), campo('Tempo (minuti)', tempo)),
      h('div', { class: 'field' },
        h('span', { class: 'lbl' }, 'Foto (facoltativa)'),
        h('div', { class: 'foto-box' }, anteprima,
          h('label', { class: 'btn' }, 'Scegli foto', inputFile),
          btnRimuovi)
      ),
      campo('Persone per cui è pensata la ricetta', porzioni, 'Di solito 4. Servirà per scalare le quantità.'),
      h('div', { class: 'field' },
        h('label', null, h('span', { class: 'lbl' }, 'Ingredienti'), ingredienti),
        h('p', { class: 'hint' }, 'Uno per riga, ad esempio «200 g farina» o «2 uova». Una riga che finisce con «:» (es. «Per la pasta:») crea un gruppo.'),
        h('details', { class: 'interpreta' }, h('summary', null, 'Controlla come ho letto gli ingredienti'), lettura)
      ),
      campo('Preparazione', passaggi),
      campo('Note', note),
      campo('Link della ricetta originale', fonte),
      h(
        'div',
        { class: 'formbar' },
        h('div', null,
          h('a', { class: 'btn', href: esistente ? '#/r/' + encodeURIComponent(esistente.id) : '#/' }, 'Annulla'),
          h('button', { class: 'btn primary', type: 'button', onclick: salva }, 'Salva')
        )
      )
    );

    async function salva() {
      const t = titolo.value.trim();
      if (!t) {
        toast('Inserisci un titolo');
        titolo.focus();
        return;
      }
      const url = normalizzaUrl(fonte.value);
      if (url === null) {
        toast('Il link non sembra valido');
        fonte.focus();
        return;
      }
      const ora = Date.now();
      const nuova = pulisci({
        ...(esistente || {}),
        id: esistente ? esistente.id : uid(),
        titolo: t,
        categoria: categoria.value,
        tempo: parseInt(tempo.value, 10) || null,
        porzioni: parseInt(porzioni.value, 10) || 4,
        ingredienti: righe(ingredienti.value),
        passaggi: righe(passaggi.value).map(senzaNumero),
        note: note.value.trim(),
        fonte: url,
        foto,
        creata: esistente ? esistente.creata : ora,
        modificata: ora,
      });
      try {
        await dbSalva(nuova);
        await ricarica();
        toast('Ricetta salvata');
        location.hash = '#/r/' + encodeURIComponent(nuova.id);
      } catch {
        toast('Non sono riuscito a salvare. Spazio esaurito?');
      }
    }

    aggiornaLettura();
    requestAnimationFrame(() => [ingredienti, passaggi, note].forEach(autoAltezza));
    return radice;
  }

  /* ---------- vista: impostazioni e backup ---------- */

  async function esporta() {
    const nome = `ricettario-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([JSON.stringify({ app: 'ricettario', versione: 1, esportato: new Date().toISOString(), ricette })], nome, {
      type: 'application/json',
    });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Backup Ricettario' });
      } else {
        const url = URL.createObjectURL(file);
        const a = h('a', { href: url, download: nome });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      LS.set('ricettario.backup', new Date().toISOString());
      toast('Backup creato');
      route();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('Non sono riuscito a creare il backup');
    }
  }

  async function importa(file) {
    try {
      const dati = JSON.parse(await file.text());
      if (!dati || dati.app !== 'ricettario' || !Array.isArray(dati.ricette)) throw new Error('formato');
      const esistenti = new Map(ricette.map((r) => [r.id, r]));
      const daSalvare = [];
      let nuove = 0;
      let aggiornate = 0;
      for (const g of dati.ricette) {
        const r = pulisci(g);
        if (!r) continue;
        const e = esistenti.get(r.id);
        if (!e) { nuove++; daSalvare.push(r); }
        else if (r.modificata > e.modificata) { aggiornate++; daSalvare.push(r); }
      }
      if (daSalvare.length) await dbSalvaMolte(daSalvare);
      await ricarica();
      toast(`Importate: ${nuove} nuove, ${aggiornate} aggiornate`);
      route();
    } catch {
      toast('Questo file non è un backup valido');
    }
  }

  function vistaImpostazioni() {
    document.title = 'Impostazioni';
    const ultimo = LS.get('ricettario.backup');
    const quando = ultimo
      ? new Date(ultimo).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })
      : 'mai';
    const radice = h('div');
    radice.append(h('header', { class: 'pagehead' }, h('h1', { class: 'page-title' }, 'Impostazioni')));

    const info = h('p', { class: 'muted small' });
    if (navigator.storage && navigator.storage.persisted) {
      navigator.storage.persisted().then((p) => {
        info.textContent = p
          ? 'Archivio protetto dalla pulizia automatica del browser.'
          : 'Il browser potrebbe cancellare i dati se lo spazio scarseggia: fai backup ogni tanto.';
      });
    }

    radice.append(
      h('h2', { class: 'sec' }, 'Backup'),
      h('div', { class: 'box' },
        h('p', null, 'Le ricette sono salvate solo su questo dispositivo. Un backup ti permette di non perderle e di spostarle su un altro telefono.'),
        h('p', { class: 'muted small' }, `${ricette.length} ${ricette.length === 1 ? 'ricetta' : 'ricette'} · ultimo backup: ${quando}`),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: esporta }, 'Crea backup'),
          h('label', { class: 'btn' }, 'Importa backup',
            h('input', {
              type: 'file',
              accept: '.json,application/json',
              onchange: (e) => {
                const f = e.target.files && e.target.files[0];
                if (f) importa(f);
                e.target.value = '';
              },
            }))
        ),
        info
      ),

      h('h2', { class: 'sec' }, 'Importazione da link'),
      h('div', { class: 'box' },
        h('p', null, 'Per leggere le ricette l’app scarica la pagina tramite servizi gratuiti di terze parti: a loro arriva solo l’indirizzo del link che importi.'),
        h('label', { class: 'field', for: 'proxy-mio' },
          h('span', { class: 'lbl' }, 'Il tuo servizio personale (facoltativo)'),
          h('input', {
            id: 'proxy-mio', class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off',
            placeholder: 'https://…workers.dev', value: LS.get('ricettario.proxy') || '',
            onchange: (e) => {
              const v = e.target.value.trim();
              if (v && !/^https:\/\//i.test(v)) return toast('L’indirizzo deve iniziare con https://');
              LS.set('ricettario.proxy', v);
              toast(v ? 'Servizio salvato' : 'Servizio rimosso');
            },
          }),
          h('p', { class: 'hint' }, 'Se l’importazione smette di funzionare, un servizio tuo (gratuito su Cloudflare) è più affidabile. Posso guidarti.'))
      ),

      h('h2', { class: 'sec' }, 'Installa come app'),
      h('div', { class: 'box' },
        h('ul', null,
          h('li', null, 'iPhone: apri il sito in Safari, tocca Condividi e poi «Aggiungi a Home».'),
          h('li', null, 'Android: nel menu ⋮ di Chrome scegli «Installa app» o «Aggiungi a schermata Home».')
        ),
        h('p', { class: 'muted small' }, 'Su iPhone è importante: le app aggiunte alla Home non vengono ripulite dopo qualche giorno di inattività.')
      ),

      h('h2', { class: 'sec' }, 'Zona delicata'),
      h('div', { class: 'box' },
        h('p', null, 'Elimina tutte le ricette da questo dispositivo.'),
        h('button', {
          class: 'btn danger block',
          type: 'button',
          onclick: async () => {
            if (!ricette.length) return toast('Non c’è nulla da eliminare');
            if (!confirm('Eliminare TUTTE le ricette? Non si può annullare.')) return;
            if (!confirm('Ultima conferma: eliminare definitivamente tutto?')) return;
            await dbSvuota();
            await ricarica();
            toast('Archivio svuotato');
            route();
          },
        }, 'Elimina tutte le ricette')
      ),
      h('p', { class: 'muted small', style: 'margin-top:28px;text-align:center' }, 'Ricettario · versione 1')
    );
    return radice;
  }

  /* ---------- ricetta di esempio ---------- */

  async function aggiungiEsempio() {
    const ora = Date.now();
    const r = pulisci({
      id: uid(),
      titolo: 'Spaghetti alla carbonara (esempio)',
      categoria: 'Primi',
      tempo: 25,
      porzioni: 4,
      ingredienti: [
        '320 g spaghetti',
        '150 g guanciale',
        '6 tuorli',
        '50 g pecorino romano grattugiato',
        'pepe nero macinato q.b.',
        'sale q.b.',
      ],
      passaggi: [
        'Taglia il guanciale a listarelle e rosolalo in padella a fuoco basso, senza aggiungere grassi, finché è dorato e croccante. Spegni il fuoco.',
        'In una ciotola sbatti i tuorli con il pecorino e abbondante pepe macinato al momento, fino a ottenere una crema.',
        'Lessa gli spaghetti in acqua salata, scolali al dente e tieni da parte un mestolo di acqua di cottura.',
        'Versa la pasta nella padella con il guanciale, a fuoco spento, e mescola.',
        'Aggiungi la crema di uova allungandola con un po’ di acqua di cottura e mescola velocemente finché diventa cremosa. Servi subito con altro pepe e pecorino.',
      ],
      note: 'Ricetta di esempio per provare l’app: puoi modificarla o eliminarla.',
      creata: ora,
      modificata: ora,
    });
    await dbSalva(r);
    await ricarica();
    location.hash = '#/r/' + encodeURIComponent(r.id);
  }

  /* ---------- navigazione ---------- */

  function mostra(nodo, tab, conBarra) {
    view.replaceChildren(nodo);
    tabs.hidden = !!conBarra;
    tabs.querySelectorAll('a').forEach((a) => {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function route() {
    const parti = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const [nome, id] = parti;
    if (nome !== 'new') ui.bozza = null;
    if (view.firstChild && view.dataset.vista === 'elenco') ui.scroll = window.scrollY;
    document.title = 'Ricettario';

    if (nome === 'r' && id) {
      view.dataset.vista = 'ricetta';
      mostra(vistaRicetta(id), 'elenco');
      window.scrollTo(0, 0);
    } else if (nome === 'new') {
      view.dataset.vista = 'modulo';
      document.title = 'Nuova ricetta';
      mostra(vistaModulo(null), 'nuova', true);
      window.scrollTo(0, 0);
    } else if (nome === 'edit' && id) {
      view.dataset.vista = 'modulo';
      document.title = 'Modifica ricetta';
      mostra(vistaModulo(id), 'nuova', true);
      window.scrollTo(0, 0);
    } else if (nome === 'settings') {
      view.dataset.vista = 'impostazioni';
      mostra(vistaImpostazioni(), 'impostazioni');
      window.scrollTo(0, 0);
    } else {
      view.dataset.vista = 'elenco';
      mostra(vistaElenco(), 'elenco');
      window.scrollTo(0, ui.scroll || 0);
    }
  }

  /* ---------- avvio ---------- */

  async function avvia() {
    try {
      await ricarica();
    } catch {
      view.replaceChildren(
        h('div', { class: 'vuoto' },
          h('p', null, 'Questo browser non permette di salvare i dati. Se stai usando la navigazione privata, riprova in una finestra normale.'))
      );
      tabs.hidden = true;
      return;
    }
    window.addEventListener('hashchange', route);
    route();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.__ANTEPRIMA__) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  avvia();
})();

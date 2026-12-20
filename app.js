/* Ricettario: elenco, scheda ricetta, importazione da link, lista della spesa, stampa, backup.
   I dati restano sul dispositivo (IndexedDB). Nessun server, nessun account. */
(() => {
  'use strict';

  const I = window.Ingredienti;
  const S = window.Spesa;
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
      completi: elenco(g.completi), // testo originale, se i passaggi sono una sintesi
      sintesi: !!g.sintesi,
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

    let persone = nellaSpesa(r.id) ? nellaSpesa(r.id).persone : r.porzioni;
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
      const c = nellaSpesa(r.id);
      btnSpesa.textContent = !c ? 'Aggiungi alla spesa' : c.persone === persone ? 'Togli dalla spesa' : `Aggiorna la spesa a ${persone}`;
      btnSpesa.classList.toggle('primary', !c || c.persone !== persone);
    };
    const btnSpesa = h('button', {
      class: 'btn block noprint',
      type: 'button',
      onclick: () => {
        const c = nellaSpesa(r.id);
        if (c && c.persone === persone) {
          togliDaSpesa(r.id);
          toast('Tolta dalla spesa');
        } else {
          mettiInSpesa(r.id, persone);
          toast(c ? 'Spesa aggiornata' : 'Aggiunta alla spesa');
        }
        disegna();
      },
    });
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
    if (r.ingredienti.length) colIngr.append(elenco, h('div', { class: 'spesa-btn noprint' }, btnSpesa));
    else colIngr.append(h('p', { class: 'muted' }, 'Nessun ingrediente inserito.'));
    disegna();

    const colPassi = h('section', null, h('h2', { class: 'sec' }, 'Preparazione'));
    if (r.passaggi.length) {
      const passi = h('ul', { class: 'steps' });
      const azioni = h('div', { class: 'noprint sintesi-azioni' });
      let originale = false;
      const mostraPassi = () => {
        passi.replaceChildren(...(originale ? r.completi : r.passaggi).map((p) => h('li', null, h('p', null, p))));
        const lunghi = r.passaggi.join(' ').split(/\s+/).length > 60;
        azioni.replaceChildren(
          !r.sintesi && lunghi ? h('button', { class: 'btn block', type: 'button', onclick: sintetizza }, 'Sintetizza i passaggi') : '',
          r.completi.length ? h('button', { class: 'btn block', type: 'button', onclick: () => { originale = !originale; mostraPassi(); } },
            originale ? 'Mostra la sintesi' : 'Mostra il testo completo') : '');
      };
      const sintetizza = async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = 'Sintetizzo…';
        const lungo = r.completi.length ? r.completi : r.passaggi;
        const esito = await sintesiIA({ titolo: r.titolo, ingredienti: r.ingredienti, passaggi: lungo });
        if (!esito.ok) {
          toast(esito.messaggio);
          mostraPassi();
          return;
        }
        Object.assign(r, { passaggi: esito.passaggi, completi: lungo, sintesi: true, modificata: Date.now() });
        await dbSalva(r);
        originale = false;
        mostraPassi();
        toast('Passaggi sintetizzati');
      };
      mostraPassi();
      colPassi.append(passi, azioni);
    }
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
            togliDaSpesa(r.id);
            await ricarica();
            location.hash = '#/';
            toast('Ricetta eliminata');
          },
        }, 'Elimina')
      )
    );
    return radice;
  }

  /* ---------- lista della spesa: dati ----------
     Si salvano le ricette scelte e ciò che l'utente ha toccato; le voci si ricalcolano ogni volta.
     voci[chiave] = { per, stato: 'ho' | 'manca', preso, qta, nome, via }
     "per" è la quantità a cui si riferisce la scelta: se cambia, la voce torna da controllare. */

  const K_SPESA = 'ricettario.spesa';
  const limita = (n) => Math.min(99, Math.max(1, Math.round(Number(n)) || 4));

  /* ---------- date e pasti della settimana ---------- */
  const PASTI = ['pranzo', 'cena'];
  const NOME_PASTO = { pranzo: 'Pranzo', cena: 'Cena' };
  const SLOT_OK = /^\d{4}-\d\d-\d\d\|(?:pranzo|cena)$/;
  const GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const GIORNI_LUNGHI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
  const due = (n) => String(n).padStart(2, '0');
  const isoDi = (d) => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
  const daIso = (t) => { const [a, m, g] = t.split('-').map(Number); return new Date(a, m - 1, g); };
  const oggi = () => isoDi(new Date());
  const piuGiorni = (t, n) => { const d = daIso(t); d.setDate(d.getDate() + n); return isoDi(d); };
  const giorniTra = (a, b) => Math.round((daIso(b) - daIso(a)) / 86400000);
  const ordineSlot = (x) => x.split('|')[0] + (x.endsWith('pranzo') ? '1' : '2');
  const ordinaPasti = (l) => l.sort((a, b) => (ordineSlot(a.slot) < ordineSlot(b.slot) ? -1 : 1));
  function nomeSlot(x, lungo) {
    const [g, p] = x.split('|');
    const d = daIso(g);
    return lungo ? `${GIORNI_LUNGHI[d.getDay()]} ${d.getDate()}, ${p}` : `${GIORNI[d.getDay()]} ${d.getDate()} ${p}`;
  }
  const K_PREF = 'ricettario.preferenze';
  const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

  function pulisciSpesa(g) {
    g = oggetto(g);
    const voci = {};
    for (const [k, v] of Object.entries(oggetto(g.voci))) {
      const o = oggetto(v);
      voci[k] = {
        per: String(o.per || ''),
        stato: o.stato === 'ho' || o.stato === 'manca' ? o.stato : null,
        preso: !!o.preso,
        via: !!o.via,
        qta: typeof o.qta === 'string' ? o.qta.slice(0, 80) : null,
        nome: typeof o.nome === 'string' && o.nome.trim() ? o.nome.slice(0, 120) : null,
      };
    }
    return {
      ricette: (Array.isArray(g.ricette) ? g.ricette : [])
        .filter((x) => x && x.id)
        .map((x) => ({
          k: x.k ? String(x.k).slice(0, 60) : uid(),
          id: String(x.id),
          persone: limita(x.persone),
          pasti: ordinaPasti((Array.isArray(x.pasti) ? x.pasti : [])
            .filter((q) => q && SLOT_OK.test(q.slot))
            .map((q) => ({ slot: q.slot, persone: limita(q.persone) }))),
        })),
      extra: (Array.isArray(g.extra) ? g.extra : []).map((x) => String(x).trim().slice(0, 200)).filter(Boolean),
      voci,
      modo: g.modo === 'spesa' ? 'spesa' : 'casa',
      persone: limita(g.persone),
      inizio: /^\d{4}-\d\d-\d\d$/.test(g.inizio || '') ? g.inizio : oggi(),
      fuori: [...new Set((Array.isArray(g.fuori) ? g.fuori : []).filter((x) => SLOT_OK.test(x)))],
    };
  }
  function pulisciPref(g) {
    g = oggetto(g);
    const testi = (o) => Object.fromEntries(Object.entries(oggetto(o)).map(([k, v]) => [k, String(v).slice(0, 120)]));
    const st = oggetto(g.settimana);
    const settimana = {
      // persone a tavola per pasto; le versioni precedenti avevano un solo numero
      persone: {
        pranzo: limita(oggetto(st.persone).pranzo ?? st.persone),
        cena: limita(oggetto(st.persone).cena ?? st.persone),
      },
      pranzo: st.pranzo !== false,
      cena: st.cena !== false,
      auto: st.auto !== false,
    };
    if (!settimana.pranzo && !settimana.cena) settimana.cena = true;
    return { sempre: testi(g.sempre), reparti: testi(g.reparti), settimana };
  }
  function leggiJson(k) {
    try { return JSON.parse(LS.get(k) || 'null'); } catch { return null; }
  }

  let spesa = pulisciSpesa(leggiJson(K_SPESA));
  let pref = pulisciPref(leggiJson(K_PREF));

  function salvaSpesa() {
    LS.set(K_SPESA, JSON.stringify(spesa));
    aggiornaPallino();
  }
  const salvaPref = () => LS.set(K_PREF, JSON.stringify(pref));
  const nellaSpesa = (id) => spesa.ricette.find((x) => x.id === id);

  function mettiInSpesa(id, persone) {
    const c = nellaSpesa(id);
    if (c) c.persone = persone;
    else spesa.ricette.push({ k: uid(), id, persone, pasti: [] });
    salvaSpesa();
  }
  function togliDaSpesa(id) {
    spesa.ricette = spesa.ricette.filter((x) => x.id !== id);
    salvaSpesa();
  }

  // Voci pronte da mostrare: stato = 'compra' | 'ho' | 'verifica'
  function vociSpesa() {
    const scelte = spesa.ricette
      .map((s) => [s, ricette.find((r) => r.id === s.id)])
      .filter(([, r]) => r)
      .map(([s, r]) => ({ titolo: r.titolo, fattore: s.persone / r.porzioni, ingredienti: r.ingredienti }));
    return S.genera(scelte, spesa.extra, pref)
      .map((v) => {
        const salvata = spesa.voci[v.key];
        const o = salvata && salvata.per === v.qta ? salvata : {};
        const base = v.sempre ? 'ho' : v.dispensa ? 'verifica' : 'compra';
        return {
          ...v,
          calcolata: v.qta,
          nome: (salvata && salvata.nome) || v.nome,
          qta: o.qta != null ? o.qta : v.qta,
          stato: o.stato === 'ho' ? 'ho' : o.stato === 'manca' ? 'compra' : base,
          preso: !!o.preso,
          via: !!o.via,
        };
      })
      .filter((v) => !v.via);
  }

  function segna(v, cambi) {
    const prima = spesa.voci[v.key];
    const valida = prima && prima.per === v.calcolata ? prima : { nome: prima ? prima.nome : null };
    spesa.voci[v.key] = { ...valida, per: v.calcolata, ...cambi };
    salvaSpesa();
  }

  function aggiornaPallino() {
    const el = $('#conta-spesa');
    if (!el) return;
    const n = vociSpesa().filter((v) => v.stato === 'compra' && !v.preso).length;
    el.textContent = n > 99 ? '99+' : String(n);
    el.hidden = !n;
  }

  function perReparto(voci) {
    return S.NOMI_REPARTI.map((r) => [r, voci.filter((v) => v.reparto === r)]).filter(([, l]) => l.length);
  }

  function testoSpesa() {
    const voci = vociSpesa();
    const riga = (v) => '- ' + v.nome + (v.qta ? ': ' + v.qta : '');
    const blocchi = perReparto(voci.filter((v) => v.stato === 'compra' && !v.preso)).map(([r, l]) => r.toUpperCase() + '\n' + l.map(riga).join('\n'));
    const verifica = voci.filter((v) => v.stato === 'verifica');
    if (verifica.length) blocchi.push('DA VERIFICARE IN CASA\n' + verifica.map(riga).join('\n'));
    return blocchi.length ? 'Lista della spesa\n\n' + blocchi.join('\n\n') : '';
  }

  async function copia(testo) {
    try {
      await navigator.clipboard.writeText(testo);
      return true;
    } catch {
      const ta = h('textarea', { style: 'position:fixed;opacity:0', readonly: true });
      ta.value = testo;
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { /* ignora */ }
      ta.remove();
      return ok;
    }
  }

  async function condividiSpesa() {
    const testo = testoSpesa();
    if (!testo) return toast('Non c’è nulla da condividere');
    if (navigator.share) {
      try {
        await navigator.share({ text: testo });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    toast((await copia(testo)) ? 'Lista copiata: incollala dove vuoi' : 'Non riesco a condividere da qui');
  }

  /* ---------- lista della spesa: viste ---------- */

  function contatore(valore, cambia, etichetta) {
    const n = h('span', { class: 'n', 'aria-live': 'polite' }, String(valore));
    const passo = (d) => {
      const nuovo = Math.min(99, Math.max(1, valore + d));
      if (nuovo === valore) return;
      valore = nuovo;
      n.textContent = String(nuovo);
      cambia(nuovo);
    };
    return h('div', { class: 'stepper', role: 'group', 'aria-label': etichetta },
      h('button', { type: 'button', 'aria-label': 'Meno persone', onclick: () => passo(-1) }, '−'),
      n,
      h('button', { type: 'button', 'aria-label': 'Più persone', onclick: () => passo(1) }, '+'));
  }

  function vistaScegli() {
    const radice = h('div');
    const conta = h('p', { class: 'sub', role: 'status' });
    radice.append(
      h('a', { class: 'back', href: '#/spesa' }, '‹ Spesa'),
      h('header', { class: 'pagehead' }, h('h1', { class: 'page-title' }, 'Scegli le ricette'), conta)
    );
    const aggiornaConta = () => {
      const n = spesa.ricette.filter((s) => ricette.some((r) => r.id === s.id)).length;
      conta.textContent = n === 0 ? 'Tocca le ricette da cucinare.' : n === 1 ? '1 ricetta scelta' : `${n} ricette scelte`;
    };
    const lista = h('div', { class: 'list' });
    let q = '';
    const disegna = () => {
      const l = ricette
        .filter((r) => r.titolo.toLowerCase().includes(q))
        .sort((a, b) => a.titolo.localeCompare(b.titolo, 'it'));
      lista.replaceChildren(...(l.length ? l.map(rigaScelta) : [h('p', { class: 'muted' }, 'Nessuna ricetta trovata.')]));
    };
    function rigaScelta(r) {
      const riga = h('div', { class: 'scelta' });
      const ridisegna = () => {
        const s = nellaSpesa(r.id);
        riga.classList.toggle('on', !!s);
        riga.replaceChildren(
          h('button', {
            type: 'button', class: 'scelta-btn', 'aria-pressed': String(!!s),
            onclick: () => {
              if (s) togliDaSpesa(r.id);
              else mettiInSpesa(r.id, spesa.persone);
              ridisegna();
              aggiornaConta();
            },
          },
          h('span', { class: 'spunta', 'aria-hidden': 'true' }, s ? '✓' : ''),
          h('span', { class: 'scelta-testo' },
            h('span', { class: 'ctitle' }, r.titolo),
            h('span', { class: 'cmeta' }, [r.categoria, fmtTempo(r.tempo)].filter(Boolean).join(' · ')))),
          s ? h('div', { class: 'scelta-pers' }, h('span', { class: 'muted small' }, 'Persone'),
            contatore(s.persone, (n) => mettiInSpesa(r.id, n), `Persone per ${r.titolo}`)) : ''
        );
      };
      ridisegna();
      return riga;
    }
    aggiornaConta();
    disegna();
    radice.append(
      h('div', { class: 'persone-tutte' },
        h('span', null, 'Persone per tutte'),
        contatore(spesa.persone, (n) => {
          spesa.persone = n;
          spesa.ricette.forEach((s) => { s.persone = n; });
          salvaSpesa();
          disegna();
        }, 'Persone per tutte le ricette')),
      h('input', {
        type: 'search', class: 'input', placeholder: 'Cerca per titolo', 'aria-label': 'Cerca ricette per titolo', autocomplete: 'off',
        oninput: (e) => { q = e.target.value.trim().toLowerCase(); disegna(); },
      }),
      h('div', { style: 'height:12px' }),
      lista,
      h('div', { class: 'formbar' }, h('div', null, h('a', { class: 'btn primary', href: '#/spesa' }, 'Fatto')))
    );
    return radice;
  }

  function vistaSpesa() {
    document.title = 'Lista della spesa';
    const radice = h('div');
    const contenuto = h('div');
    const sotto = h('p', { class: 'sub', role: 'status' });
    radice.append(h('header', { class: 'pagehead' }, h('h1', { class: 'page-title' }, 'Spesa'), sotto), contenuto);

    function aggiungiAMano() {
      const campo = h('input', {
        class: 'input', type: 'text', autocomplete: 'off', enterkeyhint: 'done', maxlength: '200',
        placeholder: 'Aggiungi altro, es. 2 l latte', 'aria-label': 'Aggiungi una voce alla lista',
      });
      return h('form', {
        class: 'aggiungi',
        onsubmit: (e) => {
          e.preventDefault();
          const t = campo.value.trim();
          if (!t) return;
          const nuova = S.genera([], [t], pref)[0];
          if (!nuova) return toast('Non riesco a leggere questa voce');
          spesa.extra.push(t);
          // Se l'avevi tolta o segnata come «ce l'ho», riscriverla vuol dire che serve.
          const v = S.genera(vociScelte(), spesa.extra, pref).find((x) => x.key === nuova.key);
          if (v) spesa.voci[v.key] = { nome: (spesa.voci[v.key] || {}).nome || null, per: v.qta, stato: 'manca' };
          salvaSpesa();
          disegna();
          const c = contenuto.querySelector('.aggiungi input');
          if (c) c.focus();
          toast(nuova.nome + ' in lista');
        },
      }, campo, h('button', { class: 'btn', type: 'submit', 'aria-label': 'Aggiungi' }, '+'));
    }

    function vociScelte() {
      return spesa.ricette.map((s) => [s, ricette.find((r) => r.id === s.id)]).filter(([, r]) => r)
        .map(([s, r]) => ({ titolo: r.titolo, fattore: s.persone / r.porzioni, ingredienti: r.ingredienti }));
    }

    const etichetta = (v, conRicette) => h('span', { class: 'vt' },
      h('span', { class: 'vn' }, v.nome),
      conRicette && v.ricette.length ? h('span', { class: 'vr' }, v.ricette.join(', ')) : null);

    const altro = (v) => h('button', {
      type: 'button', class: 'puntini', 'aria-label': `Modifica ${v.nome}`, onclick: () => foglio(v),
    }, '⋯');

    // In casa: si decide che cosa serve davvero.
    function rigaCasa(v) {
      const scegli = (stato) => {
        segna(v, { stato, preso: false });
        disegna();
      };
      const pulsante = (testo, attivo, stato) => h('button', {
        type: 'button', class: 'mini' + (attivo ? ' on' : ''), 'aria-pressed': String(attivo),
        'aria-label': `${testo}: ${v.nome}`, onclick: () => scegli(stato),
      }, testo);
      if (!v.dispensa && !v.sempre) {
        const ho = v.stato === 'ho';
        return h('li', { class: 'voce una' + (ho ? ' ho' : '') },
          h('button', { type: 'button', class: 'voce-info', 'aria-label': `Modifica ${v.nome}`, onclick: () => foglio(v) },
            etichetta(v, true), h('span', { class: 'vq' }, v.qta)),
          pulsante('Ce l’ho', ho, ho ? 'manca' : 'ho'));
      }
      return h('li', { class: 'voce' + (v.stato === 'ho' ? ' ho' : '') },
        h('button', { type: 'button', class: 'voce-info', 'aria-label': `Modifica ${v.nome}`, onclick: () => foglio(v) },
          etichetta(v, true), h('span', { class: 'vq' }, v.qta)),
        h('div', { class: 'minis' },
          pulsante('Ce l’ho', v.stato === 'ho', 'ho'),
          pulsante('Compra', v.stato === 'compra', 'manca')));
    }

    // Al supermercato: un tocco e la voce è nel carrello.
    function rigaSpesa(v) {
      return h('li', { class: 'voce spesa' + (v.preso ? ' preso' : '') },
        h('button', {
          type: 'button', class: 'prendi', 'aria-pressed': String(v.preso),
          onclick: () => {
            segna(v, { preso: !v.preso, stato: 'manca' });
            disegna();
          },
        }, h('span', { class: 'spunta', 'aria-hidden': 'true' }, v.preso ? '✓' : ''), etichetta(v, false), h('span', { class: 'vq' }, v.qta)),
        altro(v));
    }

    function foglio(v) {
      const nome = h('input', { class: 'input', type: 'text', value: v.nome, maxlength: '120', autocomplete: 'off' });
      const qta = h('input', { class: 'input', type: 'text', value: v.qta, maxlength: '80', autocomplete: 'off', placeholder: 'es. 500 g' });
      const reparto = h('select', { class: 'input' }, S.NOMI_REPARTI.map((r) => h('option', { value: r, selected: r === v.reparto }, r)));
      const sempre = h('input', { type: 'checkbox', id: 'sempre-in-casa', checked: v.sempre });
      const d = h('dialog', { class: 'foglio', tabindex: '-1', autofocus: true, 'aria-label': `Modifica ${v.nome}` });
      const chiudi = () => { d.close(); d.remove(); };
      d.append(
        h('h2', { class: 'foglio-titolo' }, v.nome),
        v.righe.length ? h('ul', { class: 'origine' }, v.righe.map((r) => h('li', null, h('span', null, r.testo), h('span', { class: 'muted' }, r.da || 'aggiunto da te')))) : null,
        h('div', { class: 'two' },
          h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Nome'), nome),
          h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Quantità'), qta)),
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Reparto'), reparto),
        h('label', { class: 'check', for: 'sempre-in-casa' }, sempre, h('span', null, 'Ce l’ho sempre in casa')),
        h('div', { class: 'foglio-azioni' },
          h('button', {
            class: 'btn danger', type: 'button',
            onclick: () => {
              segna(v, { via: true });
              // le voci scritte a mano si tolgono davvero
              spesa.extra = spesa.extra.filter((t) => !S.genera([], [t], pref).some((x) => x.key === v.key));
              salvaSpesa();
              chiudi();
              disegna();
            },
          }, 'Togli'),
          h('button', { class: 'btn', type: 'button', onclick: chiudi }, 'Annulla'),
          h('button', {
            class: 'btn primary', type: 'button',
            onclick: () => {
              const cambi = {};
              const n = nome.value.trim();
              const t = qta.value.trim();
              if (n && n !== v.nome) cambi.nome = n;
              if (t !== v.qta) cambi.qta = t;
              if (reparto.value !== v.reparto) pref.reparti[v.key] = reparto.value;
              if (sempre.checked !== v.sempre) {
                if (sempre.checked) pref.sempre[v.key] = n || v.nome;
                else delete pref.sempre[v.key];
                cambi.stato = null;
              }
              salvaPref();
              segna(v, cambi);
              chiudi();
              disegna();
            },
          }, 'Salva')));
      d.addEventListener('click', (e) => { if (e.target === d) chiudi(); });
      d.addEventListener('close', () => d.remove());
      document.body.append(d);
      d.showModal();
      d.focus(); // niente tastiera finché non si tocca un campo
    }

    function disegna() {
      const scelte = spesa.ricette.map((s) => [s, ricette.find((r) => r.id === s.id)]).filter(([, r]) => r);
      const voci = vociSpesa();
      const compra = voci.filter((v) => v.stato === 'compra');
      const verifica = voci.filter((v) => v.stato === 'verifica');
      const presi = compra.filter((v) => v.preso).length;

      if (!scelte.length && !spesa.extra.length) {
        sotto.textContent = 'Scegli le ricette e la lista si fa da sola.';
        contenuto.replaceChildren(
          ricette.length
            ? h('div', { class: 'vuoto' },
                h('p', null, 'Gli ingredienti uguali vengono sommati e divisi per reparto.'),
                h('a', { class: 'btn primary', href: '#/spesa/ricette' }, 'Scegli le ricette'))
            : h('div', { class: 'vuoto' },
                h('p', null, 'Prima aggiungi almeno una ricetta al ricettario.'),
                h('a', { class: 'btn primary', href: '#/new' }, 'Aggiungi ricetta')),
          aggiungiAMano());
        return;
      }

      const inCasa = spesa.modo === 'casa';
      sotto.textContent = inCasa
        ? `${compra.length} da comprare` + (verifica.length ? ` · ${verifica.length} da verificare` : '')
        : presi === compra.length && compra.length ? 'Hai preso tutto.' : `${presi} di ${compra.length} nel carrello`;

      const modo = (id, testo) => h('button', {
        type: 'button', class: spesa.modo === id ? 'on' : '', 'aria-pressed': String(spesa.modo === id),
        onclick: () => { spesa.modo = id; salvaSpesa(); disegna(); window.scrollTo(0, 0); },
      }, testo);
      const parti = [h('div', { class: 'modi', role: 'group', 'aria-label': 'Fase' }, modo('casa', 'Controlla in casa'), modo('spesa', 'Al supermercato'))];

      if (inCasa) {
        parti.push(h('section', { class: 'box ricette-spesa' },
          scelte.map(([s, r]) => h('div', { class: 'rs' },
            h('div', { class: 'rs-t' },
              h('a', { href: '#/r/' + encodeURIComponent(r.id) }, r.titolo),
              s.pasti.length ? h('a', { class: 'rs-q', href: '#/settimana' }, s.pasti.map((q) => nomeSlot(q.slot)).join(', ')) : ''),
            contatore(s.persone, (n) => { s.persone = n; salvaSpesa(); disegna(); }, `Persone per ${r.titolo}`),
            h('button', { type: 'button', class: 'puntini', 'aria-label': `Togli ${r.titolo} dalla spesa`, onclick: () => { spesa.ricette = spesa.ricette.filter((x) => x !== s); salvaSpesa(); disegna(); } }, '×'))),
          h('a', { class: 'btn block', href: '#/spesa/ricette' }, scelte.length ? 'Cambia ricette' : 'Scegli le ricette')));
        // Le voci di dispensa restano insieme anche dopo la scelta, così non saltano sotto le dita.
        const dispensa = voci.filter((v) => v.dispensa || v.sempre);
        const resto = voci.filter((v) => !v.dispensa && !v.sempre);
        if (dispensa.length) {
          parti.push(h('h2', { class: 'sec' }, 'Dispensa da verificare'), h('ul', { class: 'voci' }, dispensa.map(rigaCasa)));
        }
        for (const [r, l] of perReparto(resto)) parti.push(h('h2', { class: 'sec' }, r), h('ul', { class: 'voci' }, l.map(rigaCasa)));
      } else {
        if (verifica.length) {
          parti.push(h('div', { class: 'avviso' },
            h('p', null, 'Non hai ancora verificato in casa: ' + verifica.map((v) => v.nome.toLowerCase()).join(', ') + '.')));
        }
        for (const [r, l] of perReparto(compra)) {
          parti.push(h('h2', { class: 'sec' + (l.every((v) => v.preso) ? ' fatto' : '') }, r), h('ul', { class: 'voci' }, l.map(rigaSpesa)));
        }
        if (!compra.length) parti.push(h('p', { class: 'muted' }, 'Non c’è nulla da comprare.'));
      }

      parti.push(
        aggiungiAMano(),
        h('div', { class: 'actions noprint' },
          h('button', { class: 'btn primary', type: 'button', onclick: condividiSpesa }, 'Condividi'),
          h('button', {
            class: 'btn', type: 'button',
            onclick: async () => {
              const t = testoSpesa();
              toast(!t ? 'Non c’è nulla da copiare' : (await copia(t)) ? 'Lista copiata' : 'Non riesco a copiare da qui');
            },
          }, 'Copia testo'),
          h('button', {
            class: 'btn danger', type: 'button',
            onclick: () => {
              if (!confirm('Svuotare la lista della spesa? Le ricette restano nel ricettario.')) return;
              spesa = pulisciSpesa({ persone: spesa.persone });
              salvaSpesa();
              disegna();
              window.scrollTo(0, 0);
            },
          }, 'Svuota lista')));
      contenuto.replaceChildren(...parti);
    }
    disegna();
    return radice;
  }

  /* ---------- settimana: calendario dei pasti ----------
     Ogni ricetta scelta (spesa.ricette) si cucina una volta per "persone" porzioni e può coprire più pasti:
     pasti = [{ slot: 'AAAA-MM-GG|cena', persone }]. Il primo pasto è quando si cucina, gli altri sono avanzi.
     La lista della spesa usa sempre "persone": calendario e spesa sono gli stessi dati. */

  const ricettaDi = (id) => ricette.find((r) => r.id === id);
  const sommaPasti = (e) => e.pasti.reduce((n, q) => n + q.persone, 0);
  const avanzano = (e) => e.persone - sommaPasti(e);
  const tavolaDi = (slot) => pref.settimana.persone[slot.split('|')[1]];
  const pastiAttivi = () => PASTI.filter((p) => pref.settimana[p]);
  const slotSettimana = () => {
    const l = [];
    for (let i = 0; i < 7; i++) for (const p of pastiAttivi()) l.push(piuGiorni(spesa.inizio, i) + '|' + p);
    return l;
  };

  function mappaPiano() {
    const m = new Map();
    for (const e of spesa.ricette) {
      const r = ricettaDi(e.id);
      if (!r) continue;
      e.pasti.forEach((q, i) => { if (!m.has(q.slot)) m.set(q.slot, { e, q, i, r }); });
    }
    return m;
  }

  function liberaSlot(slot) {
    spesa.fuori = spesa.fuori.filter((x) => x !== slot);
    for (const e of spesa.ricette) e.pasti = e.pasti.filter((q) => q.slot !== slot);
  }
  function aggiungiPasto(e, slot, persone, cucinaDiPiu) {
    liberaSlot(slot);
    e.pasti.push({ slot, persone });
    ordinaPasti(e.pasti);
    if (cucinaDiPiu) e.persone += persone;
    e.persone = limita(Math.max(e.persone, sommaPasti(e)));
  }
  function togliPasto(e, slot) {
    const q = e.pasti.find((x) => x.slot === slot);
    if (!q) return false;
    e.pasti = e.pasti.filter((x) => x !== q);
    if (!e.pasti.length) {
      spesa.ricette = spesa.ricette.filter((x) => x !== e);
      return true; // tolta anche dalla spesa
    }
    e.persone = limita(Math.max(sommaPasti(e), e.persone - q.persone));
    return false;
  }
  function spostaPasto(da, a) {
    if (da === a) return;
    const m = mappaPiano();
    const A = m.get(da);
    const B = m.get(a);
    const fuoriA = spesa.fuori.includes(a);
    if (A) A.q.slot = a;
    if (B) B.q.slot = da;
    spesa.fuori = spesa.fuori.filter((x) => x !== a);
    if (fuoriA) spesa.fuori.push(da);
    if (A) ordinaPasti(A.e.pasti);
    if (B) ordinaPasti(B.e.pasti);
  }

  // Versione automatica: le ricette scelte per la spesa vanno nei pasti liberi; gli avanzi, se ci sono, un giorno dopo.
  function distribuisci() {
    const usati = mappaPiano();
    const da = oggi() > spesa.inizio ? oggi() : spesa.inizio;
    const liberi = slotSettimana().filter((x) => x.split('|')[0] >= da && !usati.has(x) && !spesa.fuori.includes(x));
    let messe = 0;
    for (const e of spesa.ricette) {
      if (e.pasti.length || !ricettaDi(e.id) || !liberi.length) continue;
      const primo = liberi.shift();
      e.pasti.push({ slot: primo, persone: Math.min(e.persone, tavolaDi(primo)) });
      // Avanzi: un altro pasto se le porzioni rimaste bastano per quasi tutti quelli a tavola.
      while (liberi.length) {
        const resto = e.persone - sommaPasti(e);
        const giorno = e.pasti[e.pasti.length - 1].slot.split('|')[0];
        let j = liberi.findIndex((x) => x.split('|')[0] > giorno);
        if (j < 0) j = 0;
        if (resto < 1 || resto < tavolaDi(liberi[j]) * 0.75) break;
        const slot = liberi.splice(j, 1)[0];
        e.pasti.push({ slot, persone: Math.min(tavolaDi(slot), resto) });
      }
      ordinaPasti(e.pasti);
      messe++;
    }
    return messe;
  }

  function nuovaSettimana() {
    if (!confirm('Iniziare una nuova settimana? Calendario e lista della spesa ripartono da zero. Le ricette restano nel ricettario.')) return false;
    spesa = pulisciSpesa({ persone: spesa.persone });
    salvaSpesa();
    return true;
  }

  function vistaSettimana() {
    document.title = 'Settimana';
    const radice = h('div');
    const sotto = h('p', { class: 'sub', role: 'status' });
    const contenuto = h('div');
    radice.append(h('header', { class: 'pagehead' }, h('h1', { class: 'page-title' }, 'Settimana'), sotto), contenuto);
    let spostando = null;

    if (pref.settimana.auto && spesa.ricette.some((e) => !e.pasti.length && ricettaDi(e.id))) {
      const n = distribuisci();
      if (n) {
        salvaSpesa();
        setTimeout(() => toast(n === 1 ? 'Ho messo 1 ricetta nel calendario' : `Ho messo ${n} ricette nel calendario`), 300);
      }
    }

    function miniFoto(r) {
      return h('span', { class: 'mini-foto', 'aria-hidden': 'true' }, r.foto ? h('img', { src: r.foto, alt: '', loading: 'lazy' }) : emojiDi(r.categoria));
    }

    function casella(slot, mappa) {
      const a = mappa.get(slot);
      const fuori = spesa.fuori.includes(slot);
      let classe = 'casella';
      let corpo;
      let testo;
      if (a) {
        const scarse = sommaPasti(a.e) > a.e.persone;
        classe += ' piena' + (scarse ? ' attenzione' : '');
        testo = a.r.titolo;
        corpo = [miniFoto(a.r), h('span', { class: 'cas-t' },
          h('span', { class: 'cas-n' }, a.r.titolo),
          h('span', { class: 'cas-m' }, scarse ? 'Porzioni da rivedere' : (a.i > 0 ? 'Avanzi · ' : '') + `per ${a.q.persone}`))];
      } else if (fuori) {
        classe += ' fuori';
        testo = 'fuori casa';
        corpo = h('span', { class: 'cas-m' }, 'Fuori casa');
      } else {
        classe += ' vuota';
        testo = 'da scegliere';
        corpo = h('span', { class: 'cas-m' }, '+ Scegli');
      }
      if (spostando === slot) classe += ' sel';
      const pasto = slot.split('|')[1];
      return h('div', { class: 'riga-pasto' },
        h('span', { class: 'pasto-l' }, NOME_PASTO[pasto]),
        h('button', {
          type: 'button', class: classe, 'aria-label': `${nomeSlot(slot, true)}: ${testo}`,
          onclick: () => {
            if (spostando) {
              spostaPasto(spostando, slot);
              spostando = null;
              salvaSpesa();
              disegna();
            } else foglioPasto(slot);
          },
        }, corpo));
    }

    function apri(titolo, sottotitolo, costruisci) {
      const d = h('dialog', { class: 'foglio', tabindex: '-1', 'aria-label': titolo });
      const chiudi = () => { d.close(); d.remove(); };
      d.append(h('h2', { class: 'foglio-titolo' }, titolo), sottotitolo ? h('p', { class: 'muted small foglio-sub' }, sottotitolo) : '', ...costruisci(chiudi));
      d.addEventListener('click', (e) => { if (e.target === d) chiudi(); });
      d.addEventListener('close', () => d.remove());
      document.body.append(d);
      d.showModal();
      d.focus();
    }
    const fatto = (chiudi, messaggio) => { salvaSpesa(); chiudi(); disegna(); if (messaggio) toast(messaggio); };

    function foglioPasto(slot) {
      const a = mappaPiano().get(slot);
      if (a) return foglioPieno(slot, a);
      const tavola = tavolaDi(slot);
      const fuori = spesa.fuori.includes(slot);
      apri(nomeSlot(slot, true), fuori ? 'Segnato come fuori casa' : 'Che cosa mangiate?', (chiudi) => {
        const blocchi = [];
        const voce = (testo, nota, azione) => h('li', null, h('button', { type: 'button', onclick: azione },
          h('span', null, testo), nota ? h('span', { class: 'muted small' }, nota) : ''));

        const daPiazzare = spesa.ricette.filter((e) => !e.pasti.length && ricettaDi(e.id));
        if (daPiazzare.length) {
          blocchi.push(h('h3', null, 'Dalla lista della spesa'), h('ul', { class: 'scelte-pasto' }, daPiazzare.map((e) =>
            voce(ricettaDi(e.id).titolo, `${e.persone} porzioni`, () => { aggiungiPasto(e, slot, Math.min(e.persone, tavola), false); fatto(chiudi); }))));
        }
        const prima = spesa.ricette.filter((e) => e.pasti.length && ricettaDi(e.id) && ordineSlot(e.pasti[0].slot) < ordineSlot(slot));
        if (prima.length) {
          blocchi.push(h('h3', null, 'Avanzi'), h('ul', { class: 'scelte-pasto' }, prima.map((e) => {
            const resto = avanzano(e);
            return voce(ricettaDi(e.id).titolo, resto > 0 ? `ne avanzano ${resto}` : `cucini ${tavola} porzioni in più`, () => {
              aggiungiPasto(e, slot, resto > 0 ? Math.min(resto, tavola) : tavola, resto <= 0);
              fatto(chiudi);
            });
          })));
        }

        const cerca = h('input', { class: 'input', type: 'search', placeholder: 'Cerca nel ricettario', 'aria-label': 'Cerca una ricetta', autocomplete: 'off' });
        const elenco = h('ul', { class: 'scelte-pasto' });
        const mostraElenco = () => {
          const q = cerca.value.trim().toLowerCase();
          const l = ricette.filter((r) => r.titolo.toLowerCase().includes(q)).sort((x, y) => x.titolo.localeCompare(y.titolo, 'it'));
          elenco.replaceChildren(...(l.length ? l.map((r) => voce(r.titolo, r.categoria, () => {
            const e = { k: uid(), id: r.id, persone: tavola, pasti: [] };
            spesa.ricette.push(e);
            aggiungiPasto(e, slot, tavola, false);
            fatto(chiudi, 'Aggiunta anche alla spesa');
          })) : [h('li', { class: 'muted small' }, ricette.length ? 'Nessuna ricetta trovata.' : 'Il ricettario è vuoto.')]));
        };
        cerca.addEventListener('input', mostraElenco);
        mostraElenco();
        blocchi.push(h('h3', null, 'Dal ricettario'), cerca, elenco);

        blocchi.push(h('div', { class: 'foglio-azioni' },
          h('button', {
            class: 'btn', type: 'button',
            onclick: () => {
              if (fuori) spesa.fuori = spesa.fuori.filter((x) => x !== slot);
              else spesa.fuori.push(slot);
              fatto(chiudi);
            },
          }, fuori ? 'Non è più fuori casa' : 'Fuori casa o pasto libero'),
          h('button', { class: 'btn', type: 'button', onclick: chiudi }, 'Chiudi')));
        return blocchi;
      });
    }

    function foglioPieno(slot, a) {
      const { e, q, r } = a;
      const info = h('p', { class: 'small' });
      const aggiornaInfo = () => {
        const tot = sommaPasti(e);
        info.textContent = `Cucini ${e.persone} porzioni` + (e.pasti.length > 1 ? ` per ${e.pasti.length} pasti (${e.pasti.map((x) => nomeSlot(x.slot)).join(', ')})` : '') + '.' +
          (tot > e.persone ? ` Ne servono ${tot}: aumenta le porzioni.` : avanzano(e) > 0 ? ` Ne avanzano ${avanzano(e)}.` : '');
      };
      aggiornaInfo();
      const primo = e.pasti[0].slot;
      apri(r.titolo, nomeSlot(slot, true) + (primo !== slot ? ` · avanzi di ${nomeSlot(primo)}` : ''), (chiudi) => [
        info,
        h('div', { class: 'persone-tutte' },
          h('span', null, 'Persone a questo pasto'),
          contatore(q.persone, (n) => {
            const delta = n - q.persone;
            q.persone = n;
            e.persone = limita(Math.max(sommaPasti(e), e.persone + delta));
            salvaSpesa();
            aggiornaInfo();
            disegna();
          }, 'Persone a questo pasto')),
        sommaPasti(e) > e.persone ? h('button', { class: 'btn block', type: 'button', onclick: () => { e.persone = limita(sommaPasti(e)); fatto(chiudi); } }, `Cucina ${sommaPasti(e)} porzioni`) : '',
        h('div', { class: 'foglio-azioni' },
          h('a', { class: 'btn', href: '#/r/' + encodeURIComponent(r.id) }, 'Ricetta'),
          h('button', { class: 'btn', type: 'button', onclick: () => { spostando = slot; chiudi(); disegna(); window.scrollTo(0, 0); } }, 'Sposta'),
          h('button', {
            class: 'btn danger', type: 'button',
            onclick: () => fatto(chiudi, togliPasto(e, slot) ? 'Tolta anche dalla lista della spesa' : 'Pasto tolto'),
          }, 'Togli')),
      ]);
    }

    function impostazioni() {
      const st = pref.settimana;
      const salva = () => { salvaPref(); disegna(); };
      const pasto = (p) => h('button', {
        type: 'button', class: 'chip' + (st[p] ? ' on' : ''), 'aria-pressed': String(st[p]),
        onclick: () => {
          const altro = p === 'pranzo' ? 'cena' : 'pranzo';
          if (st[p] && !st[altro]) return toast('Serve almeno un pasto');
          st[p] = !st[p];
          salva();
        },
      }, NOME_PASTO[p]);
      const data = h('input', { class: 'input', type: 'date', value: spesa.inizio, 'aria-label': 'Primo giorno della settimana' });
      data.addEventListener('change', () => {
        if (!/^\d{4}-\d\d-\d\d$/.test(data.value)) return;
        const n = giorniTra(spesa.inizio, data.value);
        const sposta = (x) => piuGiorni(x.split('|')[0], n) + '|' + x.split('|')[1];
        for (const e of spesa.ricette) for (const q of e.pasti) q.slot = sposta(q.slot);
        spesa.fuori = spesa.fuori.map(sposta);
        spesa.inizio = data.value;
        salvaSpesa();
        disegna();
      });
      const auto = h('input', { type: 'checkbox', id: 'auto-settimana', checked: st.auto });
      auto.addEventListener('change', () => { st.auto = auto.checked; salvaPref(); });
      return [
        h('h2', { class: 'sec' }, 'Impostazioni della settimana'),
        h('div', { class: 'box impost-sett' },
          h('div', { class: 'persone-tutte' }, h('span', null, 'Pasti da coprire'), h('div', { class: 'pasti-scelta' }, pasto('pranzo'), pasto('cena'))),
          h('p', { class: 'lbl' }, 'Di solito a tavola'),
          pastiAttivi().map((p) => h('div', { class: 'persone-tutte' }, h('span', null, `A ${p}`),
            contatore(st.persone[p], (n) => { st.persone[p] = n; salvaPref(); }, `Persone a ${p} di solito`))),
          h('p', { class: 'hint muted small' }, 'Vale per i pasti che aggiungi da ora; per un singolo pasto, toccalo e cambia le persone.'),
          h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'La settimana parte da'), data),
          h('label', { class: 'check', for: 'auto-settimana' }, auto, h('span', null, 'Metti da sola nel calendario le ricette scelte per la spesa')),
          h('button', { class: 'btn danger block', type: 'button', onclick: () => { if (nuovaSettimana()) { disegna(); window.scrollTo(0, 0); } } }, 'Inizia una nuova settimana')),
      ];
    }

    function disegna() {
      const mappa = mappaPiano();
      const tutti = slotSettimana();
      const daCoprire = tutti.filter((x) => !spesa.fuori.includes(x));
      const coperti = daCoprire.filter((x) => mappa.has(x)).length;
      sotto.textContent = daCoprire.length ? `${coperti} di ${daCoprire.length} pasti coperti` : 'Tutti i pasti sono fuori casa.';
      const parti = [h('div', {
        class: 'copertura', role: 'progressbar', 'aria-label': 'Pasti coperti',
        'aria-valuemin': '0', 'aria-valuemax': String(daCoprire.length), 'aria-valuenow': String(coperti),
      }, h('span', { style: `width:${daCoprire.length ? Math.round((coperti / daCoprire.length) * 100) : 100}%` }))];

      if (piuGiorni(spesa.inizio, 6) < oggi()) {
        parti.push(h('div', { class: 'avviso' }, h('p', null, 'Questa settimana è finita.'),
          h('button', { class: 'btn', type: 'button', onclick: () => { if (nuovaSettimana()) disegna(); } }, 'Inizia una nuova settimana')));
      }
      const senza = spesa.ricette.filter((e) => !e.pasti.length && ricettaDi(e.id));
      if (senza.length && !spostando) {
        parti.push(h('div', { class: 'avviso' },
          h('p', null, (senza.length === 1 ? 'Non è ancora nel calendario: ' : `${senza.length} ricette della spesa non sono nel calendario: `) + senza.map((e) => ricettaDi(e.id).titolo).join(', ') + '.'),
          h('button', {
            class: 'btn', type: 'button',
            onclick: () => { const n = distribuisci(); salvaSpesa(); disegna(); toast(n ? 'Fatto: tocca un pasto per cambiarlo' : 'Non ci sono pasti liberi da oggi in poi'); },
          }, 'Distribuisci nei pasti liberi')));
      }
      if (spostando) {
        const a = mappa.get(spostando);
        parti.push(h('div', { class: 'avviso sposta' },
          h('p', null, `Tocca il pasto dove spostare «${a ? a.r.titolo : ''}». Se è occupato, i due si scambiano.`),
          h('button', { class: 'btn', type: 'button', onclick: () => { spostando = null; disegna(); } }, 'Annulla')));
      }
      if (!ricette.length) {
        parti.push(h('div', { class: 'vuoto' }, h('p', null, 'Prima aggiungi qualche ricetta al ricettario.'), h('a', { class: 'btn primary', href: '#/new' }, 'Aggiungi ricetta')));
      }
      for (let i = 0; i < 7; i++) {
        const g = piuGiorni(spesa.inizio, i);
        const d = daIso(g);
        parti.push(h('section', { class: 'giorno' + (g === oggi() ? ' oggi' : '') + (g < oggi() ? ' passato' : '') },
          h('h2', { class: 'giorno-t' }, `${GIORNI_LUNGHI[d.getDay()]} ${d.getDate()}`, g === oggi() ? h('span', { class: 'oggi-tag' }, 'oggi') : ''),
          pastiAttivi().map((p) => casella(g + '|' + p, mappa))));
      }
      if (spesa.ricette.length) parti.push(h('a', { class: 'btn primary block', href: '#/spesa' }, 'Vai alla lista della spesa'));
      if (!spostando) parti.push(...impostazioni());
      contenuto.replaceChildren(...parti);
    }
    disegna();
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
  // Prima la nostra funzione (extra/funzione-supabase.ts), poi un servizio pubblico di riserva.
  const FUNZIONE = 'https://jfmehzzbujswblutswid.supabase.co/functions/v1/leggi-ricetta';
  const PROXY = [
    (u) => FUNZIONE + '?url=' + encodeURIComponent(u),
    (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  ];

  const mioServizio = () => (LS.get('ricettario.proxy') || '').trim();

  // Sintesi scritta dall'intelligenza artificiale (extra/funzione-sintetizza.ts).
  const SINTESI = 'https://jfmehzzbujswblutswid.supabase.co/functions/v1/sintetizza';
  const MESSAGGI_SINTESI = {
    'manca-chiave': 'La sintesi non è ancora attiva: manca la chiave gratuita.',
    'chiave-non-valida': 'La chiave della sintesi non è valida: va reinserita su Supabase.',
    limite: 'Limite gratuito raggiunto per ora: riprova tra qualche minuto.',
    dati: 'Non c’è abbastanza testo da sintetizzare.',
  };

  async function sintesiIA({ titolo, ingredienti, passaggi }) {
    if (navigator.onLine === false) return { ok: false, messaggio: 'Sei offline: per la sintesi serve la connessione.' };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 60000);
    try {
      const res = await fetch(SINTESI, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ titolo, ingredienti, passaggi }),
      });
      const d = await res.json();
      const l = Array.isArray(d.passaggi) ? d.passaggi.map((x) => String(x).trim()).filter(Boolean) : [];
      if (res.ok && l.length) return { ok: true, passaggi: l };
      return { ok: false, messaggio: MESSAGGI_SINTESI[d.errore] || 'La sintesi non è riuscita: riprova tra poco.' };
    } catch {
      return { ok: false, messaggio: 'Il servizio di sintesi non risponde: riprova tra poco.' };
    } finally {
      clearTimeout(t);
    }
  }

  async function provaSintesi() {
    try {
      const d = JSON.parse(await scaricaVia(() => SINTESI, '', 'text', 15000));
      if (d.stato === 'ok') return 'Sintesi: funziona.';
      return 'Sintesi: ' + (MESSAGGI_SINTESI[d.stato] || 'il servizio non risponde, riprova tra poco.');
    } catch {
      return 'Sintesi: il servizio non risponde.';
    }
  }

  async function provaFunzione() {
    try {
      const t = await scaricaVia(() => FUNZIONE + '?prova=1', '', 'text', 12000);
      if (t.trim() === 'ok') return 'Importazione: funziona.';
    } catch { /* sotto */ }
    return navigator.onLine === false
      ? 'Sei offline: riprova con la connessione.'
      : 'Il servizio non risponde. Se l’app non si usa da tempo, il progetto Supabase potrebbe essere in pausa: va riattivato dal sito di Supabase.';
  }

  // Controlla che il servizio Cloudflare sia pubblicato con il codice giusto.
  async function provaServizio(indirizzo) {
    const prova = 'https://alessandropalis097-png.github.io/Ricettario/manifest.webmanifest';
    try {
      const testo = await scaricaVia((u) => indirizzo + (indirizzo.includes('?') ? '&' : '?') + 'url=' + encodeURIComponent(u), prova, 'text', 12000);
      if (/hello world/i.test(testo)) return 'Il servizio risponde, ma contiene ancora il testo di prova «Hello World»: va sostituito con il codice del file servizio-cloudflare.js, poi «Deploy».';
      if (/"name"\s*:/.test(testo)) return 'Funziona. Ora puoi importare le ricette da link.';
      return 'Il servizio risponde, ma non con il codice giusto: incolla di nuovo quello del file servizio-cloudflare.js, poi «Deploy».';
    } catch {
      return navigator.onLine === false
        ? 'Sei offline: riprova con la connessione.'
        : 'Non risponde nel modo giusto. Controlla l’indirizzo; se è corretto, nel servizio c’è ancora il codice di prova: incolla quello del file servizio-cloudflare.js, poi «Deploy».';
    }
  }

  function elencoProxy() {
    const lista = [];
    const mio = mioServizio();
    if (/^https:\/\//i.test(mio)) lista.push((u) => mio + (mio.includes('?') ? '&' : '?') + 'url=' + encodeURIComponent(u));
    return lista.concat(PROXY);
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
        : 'Non riesco a leggere questa pagina: il sito potrebbe bloccare la lettura automatica. Prova con un’altra fonte per la stessa ricetta. Se succede con tutti i siti, usa «Prova il servizio» nelle Impostazioni.',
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
      if (x.passaggi.join(' ').split(/\s+/).length > 60) {
        stato.textContent = 'Sintetizzo i passaggi…';
        const ia = await sintesiIA(x);
        if (ia.ok) {
          Object.assign(x, { completi: x.passaggi, passaggi: ia.passaggi, sintesi: true });
          nuovi.push('Preparazione sintetizzata. Il testo completo resta salvato nella ricetta.');
        } else {
          const corta = window.Sintesi.riassumi(x.passaggi);
          if (corta.ridotto) Object.assign(x, { completi: x.passaggi, passaggi: corta.passaggi });
          nuovi.push(ia.messaggio + (corta.ridotto ? ' Per ora ho solo accorciato il testo.' : ''));
        }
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
      placeholder: 'Un punto per riga.',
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

    // Sintesi dei passaggi, con ritorno al testo completo
    let completi = r.completi && r.completi.length ? r.completi : null;
    let sintetizzata = !!r.sintesi;
    const btnSintesi = h('button', {
      class: 'btn block', type: 'button',
      onclick: async () => {
        const lungo = completi || righe(passaggi.value).map(senzaNumero);
        if (!lungo.length) return toast('Prima scrivi la preparazione');
        btnSintesi.disabled = true;
        btnSintesi.textContent = 'Sintetizzo…';
        const esito = await sintesiIA({ titolo: titolo.value, ingredienti: righe(ingredienti.value), passaggi: lungo });
        btnSintesi.disabled = false;
        if (esito.ok) {
          completi = lungo;
          sintetizzata = true;
          passaggi.value = esito.passaggi.join('\n');
          autoAltezza(passaggi);
        } else toast(esito.messaggio);
        etichettaSintesi();
      },
    });
    const btnCompleto = h('button', {
      class: 'btn block', type: 'button', style: 'margin-top:10px',
      onclick: () => {
        passaggi.value = completi.join('\n');
        completi = null;
        sintetizzata = false;
        autoAltezza(passaggi);
        etichettaSintesi();
      },
    }, 'Rimetti il testo completo');
    const etichettaSintesi = () => {
      btnSintesi.textContent = sintetizzata ? 'Rifai la sintesi' : 'Sintetizza i passaggi';
      btnCompleto.hidden = !completi;
    };
    etichettaSintesi();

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
      h('div', { class: 'field' },
        h('label', null, h('span', { class: 'lbl' }, 'Preparazione'), passaggi),
        h('div', { style: 'height:10px' }),
        btnSintesi,
        btnCompleto),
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
        completi: completi || [],
        sintesi: sintetizzata,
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
    const file = new File([JSON.stringify({ app: 'ricettario', versione: 1, esportato: new Date().toISOString(), ricette, spesa, preferenze: pref })], nome, {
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
      if (dati.preferenze) {
        const p = pulisciPref(dati.preferenze);
        pref = { sempre: { ...p.sempre, ...pref.sempre }, reparti: { ...p.reparti, ...pref.reparti } };
        salvaPref();
      }
      if (dati.spesa && !spesa.ricette.length && !spesa.extra.length) spesa = pulisciSpesa(dati.spesa);
      salvaSpesa();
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

    const esitoServizio = h('p', { class: 'small', role: 'status' });
    const campoServizio = h('input', {
      id: 'proxy-mio', class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off',
      placeholder: 'https://…workers.dev', value: mioServizio(),
      onchange: () => salvaServizio(),
    });
    function salvaServizio() {
      const grezzo = campoServizio.value.trim();
      const v = grezzo ? normalizzaUrl(grezzo.replace(/^http:/i, 'https:')) : '';
      if (v === null) { toast('L’indirizzo non sembra valido'); return false; }
      campoServizio.value = v;
      if (v !== mioServizio()) {
        LS.set('ricettario.proxy', v);
        toast(v ? 'Servizio salvato' : 'Servizio rimosso');
      }
      return true;
    }

    const boxSempre = h('div', { class: 'box' });
    const disegnaSempre = () => {
      const voci = Object.entries(pref.sempre).sort((a, b) => a[1].localeCompare(b[1], 'it'));
      boxSempre.replaceChildren(
        h('p', { class: voci.length ? '' : 'muted' }, voci.length
          ? 'Questi ingredienti non finiscono tra le cose da comprare. Tocca per togliere.'
          : 'Nella lista della spesa tocca un ingrediente e attiva «Ce l’ho sempre in casa»: da allora non finirà più tra le cose da comprare.'),
        voci.length ? h('div', { class: 'sempre' }, voci.map(([k, nome]) => h('button', {
          type: 'button', class: 'chip', 'aria-label': `Togli ${nome}`,
          onclick: () => { delete pref.sempre[k]; salvaPref(); aggiornaPallino(); disegnaSempre(); },
        }, nome + ' ×'))) : '');
    };
    disegnaSempre();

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
        h('p', null, 'Per leggere una ricetta l’app invia l’indirizzo del link al servizio del Ricettario e, se non basta, a un servizio pubblico gratuito. Per la sintesi invia titolo, ingredienti e preparazione a Groq, un servizio di intelligenza artificiale.'),
        h('button', {
          class: 'btn block', type: 'button',
          onclick: async (e) => {
            if (!salvaServizio()) return;
            const v = mioServizio();
            const b = e.currentTarget;
            b.disabled = true;
            esitoServizio.textContent = 'Controllo…';
            esitoServizio.textContent = (v ? await provaServizio(v) : await provaFunzione()) + ' ' + (await provaSintesi());
            b.disabled = false;
          },
        }, 'Prova il servizio'),
        esitoServizio,
        h('details', { class: 'interpreta' }, h('summary', null, 'Opzione avanzata'),
        h('label', { class: 'field', for: 'proxy-mio' },
          h('span', { class: 'lbl' }, 'Indirizzo di un altro servizio'),
          campoServizio,
          h('p', { class: 'hint' }, 'Non serve per usare l’app. Se lo compili, viene provato per primo.')))
      ),

      h('h2', { class: 'sec' }, 'Sempre in casa'),
      boxSempre,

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
            spesa.ricette = [];
            salvaSpesa();
            await ricarica();
            toast('Archivio svuotato');
            route();
          },
        }, 'Elimina tutte le ricette')
      ),
      h('p', { class: 'muted small', style: 'margin-top:28px;text-align:center' }, 'Ricettario · versione 5.1')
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
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    aggiornaPallino();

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
    } else if (nome === 'settimana') {
      view.dataset.vista = 'settimana';
      mostra(vistaSettimana(), 'settimana');
      window.scrollTo(0, 0);
    } else if (nome === 'spesa') {
      view.dataset.vista = 'spesa';
      if (id === 'ricette') mostra(vistaScegli(), 'spesa', true);
      else mostra(vistaSpesa(), 'spesa');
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

/* Riduce la preparazione di una ricetta ai passaggi essenziali, in frasi brevi ("Taglia…", "Cuoci 12 minuti").
   Nessun servizio esterno: regole sull'italiano delle ricette. Tempi e temperature non vengono mai tolti.
   Funziona nel browser (window.Sintesi) e in Node (per i test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sintesi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- verbi ---------- */

  const VERBI = (
    'affettare tagliare tritare lavare sbucciare pelare spuntare eliminare versare rosolare tuffare scolare saltare mescolare girare rigirare lasciare ' +
    'amalgamare lavorare impastare infornare sfornare cucinare lessare scaldare riscaldare preriscaldare preparare realizzare grattugiare frullare montare ' +
    'setacciare spolverare spolverizzare foderare imburrare infarinare oliare salare pepare marinare adagiare sistemare prelevare spostare abbassare alzare ' +
    'aumentare continuare bagnare sfumare regolare aggiustare completare decorare arrotolare formare ricavare incorporare emulsionare sciacquare asciugare ' +
    'tamponare schiacciare passare ripassare livellare conservare raffreddare utilizzare usare portare iniziare cominciare spalmare stemperare sbriciolare ' +
    'spezzettare spezzare sminuzzare denocciolare privare impanare panare dorare tostare sbollentare assaggiare controllare verificare allungare ritagliare ' +
    'modellare accompagnare gustare terminare ultimare infilare appoggiare bucherellare irrorare glassare avvolgere sigillare tirare creare ' +
    'scavare gratinare piegare ripiegare spennellare separare sgusciare grigliare sformare scongelare filtrare pesare alternare stufare schiumare ritirare abbrustolire ' +
    'battere spremere stringere incidere capovolgere riporre porre rifinire finire arrostire ' +
    'mantecare sgranare sgocciolare strizzare ammollare ravvivare aspettare calcolare ricordare impiattare profumare aromatizzare scartare staccare ' +
    'soffriggere friggere aggiungere mettere rimettere prendere rompere sbattere cuocere togliere tenere fare dare stendere dividere sciogliere accendere spegnere ' +
    'chiudere raccogliere immergere ungere cospargere rimuovere comporre disporre sovrapporre ridurre scegliere attendere procedere riprendere cogliere estrarre ' +
    'pulire ripulire trasferire inserire unire farcire condire guarnire distribuire insaporire intiepidire appiattire diluire ammorbidire addolcire arricchire sostituire ' +
    'coprire ricoprire scoprire servire riempire rivestire bollire aprire seguire proseguire'
  ).split(' ');
  const SENZA_ISC = new Set('coprire ricoprire scoprire servire riempire rivestire bollire aprire seguire proseguire'.split(' '));
  const IRR = {
    fare: ['fai', 'fate', 'facciamo', 'facendo'], dare: ['dai', 'date', 'diamo', 'dando'], tenere: ['tieni', 'tenete', 'teniamo', 'tenendo'],
    disporre: ['disponi', 'disponete', 'disponiamo', 'disponendo'], comporre: ['componi', 'componete', 'componiamo', 'componendo'],
    porre: ['poni', 'ponete', 'poniamo', 'ponendo'], riporre: ['riponi', 'riponete', 'riponiamo', 'riponendo'],
    sovrapporre: ['sovrapponi', 'sovrapponete', 'sovrapponiamo', 'sovrapponendo'], ridurre: ['riduci', 'riducete', 'riduciamo', 'riducendo'],
    estrarre: ['estrai', 'estraete', 'estraiamo', 'estraendo'], riempire: ['riempi', 'riempite', 'riempiamo', 'riempiendo'],
    togliere: ['togli', 'togliete', 'togliamo', 'togliendo'], sciogliere: ['sciogli', 'sciogliete', 'sciogliamo', 'sciogliendo'],
    raccogliere: ['raccogli', 'raccogliete', 'raccogliamo', 'raccogliendo'], scegliere: ['scegli', 'scegliete', 'scegliamo', 'scegliendo'],
    cogliere: ['cogli', 'cogliete', 'cogliamo', 'cogliendo'],
  };
  const VOI = new Map(), NOI = new Map(), INF = new Map(), GER = new Map(), TU = new Set();
  for (const v of VERBI) {
    const r = v.slice(0, -3), c = v.slice(-3);
    let f = IRR[v];
    if (!f) {
      if (c === 'are') {
        const noi = r.endsWith('i') ? r + 'amo' : /[cg]$/.test(r) ? r + 'hiamo' : r + 'iamo';
        f = [r + 'a', r + 'ate', noi, r + 'ando'];
      } else if (c === 'ere') f = [r + 'i', r + 'ete', r + 'iamo', r + 'endo'];
      else f = [r + (SENZA_ISC.has(v) ? 'i' : 'isci'), r + 'ite', r + 'iamo', r + 'endo'];
    }
    TU.add(f[0]); VOI.set(f[1], f[0]); NOI.set(f[2], f[0]); GER.set(f[3], f[0]); INF.set(v, f[0]);
  }

  const CLITICO = /^(.+?)(lo|la|li|le|ne|vi|ci)$/;
  function conClitico(tu, cl) {
    const c = cl === 'vi' ? 'ci' : cl;
    if (tu === 'fai') return 'fa' + c[0] + c;
    if (tu === 'dai') return 'da' + c[0] + c;
    return tu + c;
  }
  // forma voi/noi (anche "tagliatelo") -> tu ("taglialo")
  function alTu(p) {
    const w = p.toLowerCase();
    if (VOI.has(w)) return VOI.get(w);
    if (NOI.has(w)) return NOI.get(w);
    const m = w.match(CLITICO);
    if (m && VOI.has(m[1])) return conClitico(VOI.get(m[1]), m[2]);
    if (m && NOI.has(m[1])) return conClitico(NOI.get(m[1]), m[2]);
    return null;
  }
  function infAlTu(p) {
    const w = p.toLowerCase();
    if (INF.has(w)) return INF.get(w);
    const m = w.match(/^(.+r)(lo|la|li|le|ne|vi|ci)$/);
    return m && INF.has(m[1] + 'e') ? conClitico(INF.get(m[1] + 'e'), m[2]) : null;
  }
  // Solo in fondo: senza clitico può essere anche un participio ("zucchine tagliate").
  const ambigua = (w) => VOI.has(w) && /(?:ate|ite)$/.test(w);
  const soloVerbo = (w) => !!alTu(w) && !ambigua(w);

  const PAROLA = /[A-Za-zÀ-ÿ]+/g;

  function inTu(frase) {
    let prec = '', precFine = 0, convertito = false;
    const infinito = infAlTu((frase.match(PAROLA) || [''])[0]) !== null;
    return frase.replace(PAROLA, (p, pos) => {
      const w = p.toLowerCase();
      const mezzo = frase.slice(precFine, pos);
      const inizio = pos === 0 || /[,;:]\s*$/.test(mezzo);
      const dopoE = /^(?:e|ed|poi|quindi|infine|intanto|subito|ora|dopodiché|o|oppure)$/.test(prec);
      let esito = null;
      let t = alTu(w);
      // verbo non in elenco, ma a inizio frase e con la desinenza del "voi"
      if (!t && (pos === 0 || inizio || (dopoE && convertito)) && w.length > 6 && /[^aeiou]ete$/.test(w) && !/^(?:parete|abete|segrete|discrete|concrete|complete)$/.test(w)) t = w.slice(0, -3) + 'i';
      if (w === 'date' && !/^\s+(?:un|una|uno|la|il)\b/i.test(frase.slice(pos + p.length))) t = null;
      if (t) {
        const participio = /(?:ate|ite|ute|ose)$/.test(prec2) && dopoE && !prec2Conv;
        if (!ambigua(w) || w === 'date' || w === 'fate') esito = t;
        else if (pos === 0 || dopoE || inizio) esito = participio ? null : t;
        else if (!/e$/.test(prec) && prec !== 'uova' && prec !== 'ben') esito = t;
      } else if (infinito && (pos === 0 || ((inizio || dopoE) && convertito))) esito = infAlTu(w);
      if (/^(?:e|ed|poi)$/.test(w)) { prec2 = precPieno; prec2Conv = precPienoConv; } else { precPieno = w; precPienoConv = !!esito; }
      const precParola = prec;
      prec = w; precFine = pos + p.length;
      if (!esito) return p;
      // "…il peperoncino mescolate tutto", "quando il pollo si secca aggiungete…": manca la virgola
      const stacca = pos > 0 && !inizio && !dopoE && (convertito || /^(?:quando|appena|dopo|una volta|trascors|passat)/i.test(frase)) && !/^(?:non|si|lo|la|li|le|ci|ne|da|a|di|per)$/.test(precParola);
      convertito = true;
      if (stacca) return '\u0001' + esito;
      return p[0] === p[0].toUpperCase() ? esito[0].toUpperCase() + esito.slice(1) : esito;
    }).replace(/\s*\u0001/g, ', ');
  }
  let prec2 = '', prec2Conv = false, precPieno = '', precPienoConv = false;

  /* ---------- pulizia ---------- */

  const DATO = /\d+\s*(?:[-–]\s*\d+\s*)?(?:°|gradi|minut|min\b|ore\b|ora\b|h\b|second|giorn)|mezz['’]?\s?ora|un['’]ora|tutta la notte|una notte/i;

  const APERTURE = [
    /^(?:prima di tutto|per prima cosa|per cominciare|per iniziare|innanzitutto|innanzi tutto|a questo punto|a parte|adesso|ora|poi|quindi|infine|successivamente|dopodich[eé]|dopo di che|in seguito|fatto questo|fatto ciò|ecco che|e|ed)\b[,:]?\s+/i,
  ];
  const PER_PREPARARE = /^per (?:preparare|fare|realizzare|cucinare|la preparazione d\S*|prepararl[ae]|la ricetta d\S*)\b/i;

  // Pezzi di frase che spiegano o consigliano ma non dicono che cosa fare.
  const SPIEGA =
    /^(?:e\s+)?(?:in modo (?:che|da)|così (?:che|da)|cosi (?:che|da)|perch[eé]|poich[eé]|altrimenti|facendo attenzione|fa(?:te|i|cendo) (?:molta )?attenzione|stando attent|sta(?:te|i) attent|mi raccomando|ovviamente|naturalmente|come (?:vedete|vedi|in foto|nella foto|da foto|mostrato)|se (?:volete|vuoi|preferite|preferisci|vi piace|ti piace|desiderate|necessario|serve|ce n|gradite)|magari|meglio se|io |a piacere|secondo i (?:vostri|propri|tuoi) gusti|in pochi (?:secondi|minuti) otterr|otterr|avrete|vedrete|dovrà|dovranno|deve |devono |sarà |così |cosi |oppure |al bisogno|se occorre|non |dipende|la qualità)/i;
  const FRASE_INUTILE =
    /(?:potrà|potranno) essere|consigli|buon appetito|curiosità|iscriv|\bvideo\b|vi aspett|fatemi sapere|^il risultato|\bpotete\b|\bpuoi\b|\bpossiamo\b|è possibile|^se (?:volete|vuoi|preferite|avete)|^ricorda|^non /i;

  function togli(frase) {
    let s = frase
      .replace(/\(([^)]*)\)/g, (t, d) => (DATO.test(d) ? t : ' '))
      .replace(/\s*\([^)]*$/, (t) => (DATO.test(t) ? t.replace('(', '') : ''))
      .replace(/,[^,()]*\)/, '')
      // "le tagliamo" -> "tagliamole"
      .replace(/\b(lo|la|li|le)\s+([a-zà-ÿ]+iamo)\b/gi, (t, c, v) => (NOI.has(v.toLowerCase()) ? v + c.toLowerCase() : t))
      .replace(/\bper da\b/gi, 'da')
      .replace(/(\d)\s+[–-]\s+(\d)/g, '$1–$2')
      .replace(/\b(\d+) ?gr\b/gi, '$1 g')
      .replace(/\s+(?:antiaderente|antiaderenti|capiente|capienti|apposit[oaie]|della stessa dimensione|della stessa grandezza|delle stesse dimensioni)(?=[\s,.]|$)/gi, '')
      .replace(/\s+(?:all['’]interno|dentro) (?:della|del|dello|dell['’]) ?\S+ stess[oa]/gi, '')
      .replace(/\s+in superficie(?=[\s,.]|$)/gi, '')
      .replace(/\s+(?:con|utilizzando|usando|aiutandov?i con) (?:un|una|uno|il|la|l['’]) ?(?:frusta|cucchiaio|cucchiaino|minipimer|mestolo|coltello|forchetta|spatola|schiumarola|mixer|frullatore|paletta|leccapentola|pinza|mattarello)(?: a mano| a immersione| elettrica| di legno| in silicone| forata| affilato)?(?=[\s,.]|$)/gi, '')
      .replace(/\s+per (?:cuocere|insaporir|amalgamar|evitare|render|mescolar|far(?:e|l[oaie]) (?:insaporire|amalgamare))[^,.;]*/gi, (t) => (DATO.test(t) ? t : ''))
      .replace(/\s+(?:velocemente|rapidamente|leggermente|completamente|perfettamente|direttamente)(?=[\s,.]|$)/gi, '')
      .replace(/\s*\bcirca\b(?=\s+\d)/gi, '')
      .replace(/\s+(?:molto |per )?bene(?=[\s,.]|$)/gi, '')
      .replace(/\s+(?:con cura|con attenzione|accuratamente|semplicemente|tranquillamente|precedentemente|brevemente|per insaporir\S+)(?=[\s,.]|$)/gi, '')
      .replace(/(^|\s)(?:utilizzando|usando|aiutandov?i|aiutandoti|servendov?i)\s+(?:con\s+|di\s+)?/gi, '$1con ')
      .replace(/\b(?:il|la|le|i|gli|lo) (?:vostr|tuo|tua|tue|tuoi|nostr)[oaeiì]?\b/gi, (t) => t.split(' ')[0])
      .replace(/\b(?:della|delle|dei|del|nella|alla|al|con il|con la) (?:vostr|nostr)[oaei]\b/gi, (t) => t.replace(/\s\S+$/, ''))
      .replace(/\s*,?\s*(?:sino|fino) ad? (?:ottenere|ottenendo)/gi, ' fino a ottenere')
      .replace(/\bil tutto\b/gi, 'tutto')
      .replace(/\b(?:precedentemente|poco alla volta|un['’]ultima volta)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    s = s.replace(/^mentre [^,]{3,60},\s*/i, 'Intanto ').replace(/^nel frattempo\b,?/i, 'Intanto').replace(/^intanto,\s*/i, 'Intanto ');
    let intanto = '';
    const m = s.match(/^intanto\s+/i);
    if (m) { intanto = 'Intanto '; s = s.slice(m[0].length); }
    for (let i = 0; i < 3; i++) for (const a of APERTURE) s = s.replace(a, '');

    // "Per preparare la frittata iniziate a spuntare le zucchine" -> "spuntate le zucchine"
    if (PER_PREPARARE.test(s)) {
      const parole = [...s.matchAll(PAROLA)];
      const v = parole.find((x, i) => i > 1 && alTu(x[0]));
      if (v) s = s.slice(v.index);
    }
    s = s
      .replace(/^(?:iniziate|cominciate|iniziamo|cominciamo|inizia|comincia|iniziare|cominciare|partite)\s+(?:col |con il |con l['’]|con |a |ad |da(?:l|lla)? )?([A-Za-zÀ-ÿ]+)/i, (t, v) => {
        const w = v.toLowerCase();
        return GER.get(w) || infAlTu(w) || t;
      });
    return { intanto, s };
  }

  /* ---------- frasi ---------- */

  function frasi(testo) {
    return String(testo)
      .replace(/([a-zà-ÿ)])\.(?=[A-ZÀ-Ý])/g, '$1. ')
      .replace(/\s+(?:e|ed|poi)\s+(?=(?:Aggiungete|Cuocete|Infornate|Servite|Mescolate|Versate|Coprite|Unite|Mettete)\b)/g, '. ')
      .replace(/([^.:;!?])\s+(?=(?:Aggiungete|Girate|Mescolate|Versate|Cuocete|Coprite|Infornate|Servite|Unite|Mettete|Ripulite|Abbassate)\b)/g, '$1. ')
      .split(/(?<=[.!?;])\s+|\s*\n+\s*/)
      .map((x) => x.replace(/[.!?;:\s]+$/, '').trim())
      .filter(Boolean);
  }

  const haAzione = (s) => (s.match(PAROLA) || []).some((p) => {
    const w = p.toLowerCase();
    if (TU.has(w) && !/^(?:forma|salta|prepara|pepa|porta|passa|tosta|bolli|fai|usa|crea|calcola)$/.test(w)) return true;
    const m = w.match(CLITICO);
    return !!m && TU.has(m[1]) && m[1].length > 2;
  });
  function iniziaConAzione(s) {
    const w = (s.replace(/^(?:e|ed|poi|quindi|infine|intanto)\s+/i, '').match(PAROLA) || [''])[0].toLowerCase();
    const m = w.match(CLITICO);
    return TU.has(w) || (!!m && (TU.has(m[1]) || /^(?:fa[lc]|da[lc])$/.test(m[1])));
  }

  function accorcia(frase) {
    const { intanto, s } = togli(frase);
    if (!s) return '';
    const conv = inTu(s);
    const dato = DATO.test(conv);
    if (conv === s && !haAzione(conv) && !dato) return '';
    if (FRASE_INUTILE.test(conv) && !dato) return '';

    // Si tengono le azioni con il loro complemento; le spiegazioni cadono fino all'azione successiva.
    const tenuti = [];
    let scarta = false;
    conv.split(/,\s+|:\s+/).forEach((c, i) => {
      const pezzo = c.trim();
      if (!pezzo) return;
      const azione = iniziaConAzione(pezzo);
      if (SPIEGA.test(pezzo) && !DATO.test(pezzo)) {
        // "altrimenti brucia e spegni": si recupera l'azione dopo la "e"
        scarta = true;
        return;
      }
      if (azione) scarta = false;
      if (scarta && !DATO.test(pezzo)) return;
      // gerundi di contorno
      if (i > 0 && !azione && /^[a-zà-ÿ]+(?:ando|endo)(?:lo|la|li|le|vi|ci|ti|si)?\b/i.test(pezzo) && !DATO.test(pezzo) && !/^(?:lasciando|aggiungendo|eliminando|unendo|alternando)/i.test(pezzo)) return;
      tenuti.push(pezzo);
    });
    let t = tenuti.join(', ')
      .replace(/\s+(?:in modo (?:che|da)|così da|altrimenti|perch[eé])\b.*$/i, (x) => (DATO.test(x) ? x : ''))
      .replace(/\s+([,.;:])/g, '$1')
      .replace(/(?:[,\s]+|\s(?:e|ed|o|con|poi))+$/, '')
      .trim();
    if (!t) return '';
    if (/^(?:Servi|Servil[aeio])\b/i.test(t)) t = t.split(',')[0];
    t = t.replace(/\s+aggiungendo (?:ancora |un po['’] di |altro |altra )[^,.]*$/i, '');
    t = intanto + (intanto ? t[0].toLowerCase() + t.slice(1) : t[0].toUpperCase() + t.slice(1));
    return t + '.';
  }

  /* ---------- passaggi ---------- */

  const parole = (l) => l.join(' ').split(/\s+/).filter(Boolean).length;
  // Da sole dicono poco: si uniscono o si tolgono se la ricetta resta lunga.
  const MINORI = /^(?:Intanto )?(?:Gira|Mescola|Amalgama|Salta|Saltal[aeio]|Girate|Mescola tutto|Gira tutto|Accompagna|Gusta)\b[^.]{0,28}\.$/;

  function riassumi(passi) {
    const originali = (Array.isArray(passi) ? passi : [passi]).map((x) => String(x).trim()).filter(Boolean);
    if (!originali.length) return { passaggi: [], ridotto: false };
    let brevi = [];
    const viste = new Set();
    originali.forEach((p, gruppo) => {
      let datoPrima = false;
      let eraIntanto = false;
      for (const f of frasi(p)) {
        if (datoPrima && /^(?:potete|puoi|possiamo|se (?:volete|vuoi|preferite))\b/i.test(f)) continue;
        prec2 = ''; prec2Conv = false; precPieno = ''; precPienoConv = false;
        let t = accorcia(f);
        if (DATO.test(t)) datoPrima = true;
        if (/^Intanto /.test(t)) {
          if (eraIntanto) t = t[8].toUpperCase() + t.slice(9);
          eraIntanto = true;
        } else if (t) eraIntanto = false;
        const k = t.toLowerCase();
        if (t && !viste.has(k)) { viste.add(k); brevi.push({ t, gruppo }); }
      }
    });
    if (!brevi.length) return { passaggi: originali, ridotto: false };
    const tot = brevi.reduce((n, x) => n + x.t.length, 0);
    if (tot > 700) {
      const senza = brevi.filter((x) => !MINORI.test(x.t) || DATO.test(x.t));
      if (senza.length >= 3) brevi = senza;
    }

    // Frasi vicine insieme, per avere pochi passaggi leggibili.
    const lung = brevi.reduce((n, x) => n + x.t.length + 1, 0);
    const meta = Math.max(90, Math.min(210, lung / 6));
    const passaggi = [];
    let ult = null;
    for (const { t, gruppo } of brevi) {
      if (ult && ult.testo.length + t.length + 1 <= meta + (gruppo === ult.gruppo ? 35 : 0) && ult.n < 3) {
        ult.testo += ' ' + t; ult.n++; ult.gruppo = gruppo;
      } else {
        ult = { testo: t, n: 1, gruppo };
        passaggi.push(ult);
      }
    }
    const esito = passaggi.map((x) => x.testo);
    const ridotto = parole(esito) < parole(originali) * 0.95;
    return { passaggi: ridotto ? esito : originali, ridotto, prima: parole(originali), dopo: parole(esito) };
  }

  return { riassumi, accorcia };
});

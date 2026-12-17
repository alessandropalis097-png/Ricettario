/* Lista della spesa: unisce gli ingredienti uguali di più ricette, li somma e li divide per reparto.
   Funziona nel browser (window.Spesa) e in Node (per i test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ingredienti.js'));
  else root.Spesa = factory(root.Ingredienti);
})(typeof self !== 'undefined' ? self : this, function (I) {
  'use strict';

  /* ---------- dizionario ----------
     Ogni voce: 'Nome mostrato | sinonimo | sinonimo {opzioni}'. Separatore: a capo.
     Singolari e plurali sono riconosciuti da soli. Opzioni:
       disp    di solito è già in casa: con dosi piccole va in "Dispensa da verificare"
       liq     liquido: g, ml e cucchiai si possono sommare
       cuc=N   grammi in un cucchiaio raso (per sommare grammi e cucchiai)
       pz=N    grammi di un pezzo (110 g di uova = 2 uova)                                */

  const REPARTI = {
    'Frutta e verdura': `
      Aglio
      Cipolle | cipolla | cipolla bianca | cipolla dorata | cipolla gialla | cipolla bionda
      Cipolle rosse | cipolla rossa | cipolla di Tropea | cipolla rossa di Tropea
      Cipollotti | cipollotto | cipolla novella
      Scalogno
      Carote
      Sedano | sedano bianco | costa di sedano | gambo di sedano
      Porri
      Patate | patate a pasta gialla | patate gialle
      Patate dolci | patata americana
      Zucchine | zucchini
      Melanzane
      Peperoni | peperone
      Peperoni rossi
      Peperoni gialli
      Pomodori | pomodoro
      Pomodorini | pomodori ciliegino | pomodorini ciliegino | pomodorini ciliegini | pomodori datterini | pomodorini datterini | datterini | ciliegini | pachino | pomodorini pachino
      Pomodori ramati | pomodoro ramato
      Insalata | lattuga | insalata mista
      Rucola | rughetta
      Radicchio | radicchio rosso
      Spinaci | spinacini | spinaci freschi
      Bietole | bieta | coste
      Cavolfiore
      Broccoli | broccolo
      Cime di rapa | broccoletti
      Cavolo nero
      Cavolo cappuccio | cappuccio
      Verza | cavolo verza
      Cavoletti di Bruxelles
      Finocchi
      Carciofi
      Asparagi
      Zucca | zucca Delica
      Cetrioli
      Fagiolini
      Piselli freschi
      Funghi | funghi misti
      Champignon | funghi champignon
      Funghi porcini | porcini
      Barbabietole | rape rosse
      Ravanelli
      Avocado
      Zenzero fresco | zenzero | radice di zenzero
      Peperoncino fresco | peperoncino fresco intero | peperoncini freschi
      Prezzemolo
      Basilico | basilico fresco
      Rosmarino
      Salvia
      Timo | timo fresco
      Menta | menta fresca
      Erba cipollina
      Aneto
      Maggiorana
      Coriandolo fresco
      Limoni | limone biologico | limone non trattato
      Arance | arancia | arancia non trattata
      Lime
      Mele
      Pere
      Banane
      Fragole
      Mirtilli
      Lamponi
      Frutti di bosco
      Pesche
      Albicocche
      Ciliegie
      Uva
      Ananas
      Kiwi
      Melograno
      Mango
      Fichi
      Castagne
      Olive fresche`,
    'Pane e forno': `
      Pane | pane raffermo | pane casereccio | pane comune
      Pancarrè | pane in cassetta | pan carrè | pane per tramezzini
      Pangrattato | pane grattugiato | pan grattato {disp cuc=8}
      Mollica di pane | mollica
      Piadine | piadina
      Focaccia
      Pane per hamburger | panini per hamburger | burger buns
      Grissini
      Crostini`,
    'Carne': `
      Petto di pollo | pollo petto | petti di pollo
      Cosce di pollo | sovracosce di pollo
      Pollo | pollo intero
      Tacchino | fesa di tacchino | petto di tacchino
      Carne macinata | carne trita | macinato | carne macinata mista | macinato misto
      Macinato di manzo | carne macinata di manzo | carne trita di manzo | carne di manzo macinata | manzo macinato | polpa di manzo macinata
      Macinato di maiale | carne macinata di maiale | carne macinata di suino | macinato di suino
      Macinato di vitello | carne macinata di vitello
      Manzo | carne di manzo | polpa di manzo
      Vitello | fettine di vitello | carne di vitello
      Maiale | lonza | lonza di maiale | arista | arista di maiale | carne di maiale
      Salsiccia | salsicce | luganega
      Agnello
      Coniglio
      Hamburger
      Würstel | wurstel`,
    'Pesce': `
      Salmone | filetto di salmone | salmone fresco | trancio di salmone
      Salmone affumicato
      Merluzzo | filetto di merluzzo | nasello
      Orata
      Branzino | spigola
      Pesce spada
      Baccalà
      Tonno fresco
      Gamberi | gamberetti | mazzancolle | code di gambero
      Calamari
      Seppie
      Polpo
      Cozze
      Vongole
      Sogliola | platessa`,
    'Latte, uova e formaggi': `
      Uova | uova medie | uova grandi | uova fresche {pz=55}
      Tuorli
      Albumi
      Latte | latte intero | latte parzialmente scremato | latte fresco | latte fresco intero {liq}
      Latte di soia {liq}
      Latte di avena | latte avena {liq}
      Latte di mandorla {liq}
      Burro | burro non salato {disp cuc=12}
      Panna fresca | panna | panna liquida | panna fresca liquida | panna liquida fresca | panna per dolci | panna da montare {liq}
      Panna da cucina | panna per cucinare {liq}
      Yogurt | yogurt bianco | yogurt naturale | yogurt bianco naturale {cuc=15}
      Yogurt greco {cuc=15}
      Parmigiano | parmigiano reggiano | parmigiano DOP | parmigiano reggiano DOP | parmesan {cuc=8}
      Grana Padano | grana | grana padano DOP {cuc=8}
      Pecorino | pecorino romano | pecorino romano DOP {cuc=8}
      Mozzarella | mozzarella fiordilatte | fiordilatte | mozzarella vaccina
      Mozzarella di bufala
      Mozzarella per pizza
      Ricotta | ricotta vaccina | ricotta fresca
      Ricotta salata
      Mascarpone
      Stracchino | crescenza
      Formaggio spalmabile | formaggio fresco spalmabile | philadelphia | robiola
      Gorgonzola
      Feta
      Scamorza | provola | provola affumicata | scamorza affumicata
      Fontina
      Emmental | emmenthal | groviera
      Asiago
      Montasio
      Burrata
      Stracciatella di burrata
      Sottilette
      Lievito di birra fresco
      Pasta sfoglia | pasta sfoglia rettangolare | pasta sfoglia rotonda
      Pasta brisée | pasta brisè
      Pasta frolla
      Base per pizza | pasta per pizza
      Besciamella
      Tofu
      Gnocchi | gnocchi di patate
      Tortellini
      Ravioli
      Lasagne fresche | sfoglie per lasagne | pasta fresca per lasagne`,
    'Salumi': `
      Prosciutto cotto
      Prosciutto crudo | prosciutto San Daniele | prosciutto crudo San Daniele | prosciutto di Parma
      Prosciutto
      Pancetta | pancetta dolce
      Pancetta affumicata | bacon
      Guanciale
      Speck
      Salame
      Mortadella
      Bresaola`,
    'Pasta, riso e legumi': `
      Pasta | pasta corta
      Spaghetti
      Linguine
      Bucatini
      Penne | penne rigate
      Rigatoni
      Fusilli
      Farfalle
      Orecchiette
      Tagliatelle
      Pappardelle
      Pastina
      Lasagne
      Riso
      Riso Carnaroli | carnaroli
      Riso Arborio | arborio
      Riso basmati | basmati
      Cous cous | couscous
      Quinoa
      Farro
      Orzo | orzo perlato
      Polenta | farina per polenta | farina di mais per polenta
      Lenticchie | lenticchie secche
      Ceci secchi
      Fagioli secchi
      Fiocchi d'avena | avena`,
    'Scatolame e conserve': `
      Passata di pomodoro | passata | salsa di pomodoro | pomodoro passato
      Pomodori pelati | pelati
      Polpa di pomodoro | pomodoro a pezzi
      Concentrato di pomodoro | doppio concentrato di pomodoro | triplo concentrato di pomodoro {disp cuc=15}
      Pomodori secchi | pomodori secchi sott'olio
      Ceci | ceci precotti | ceci in scatola | ceci lessati | ceci cotti
      Fagioli | fagioli borlotti | borlotti
      Fagioli cannellini | cannellini
      Fagioli neri
      Mais | mais dolce
      Piselli in scatola
      Tonno | tonno sott'olio | tonno sott'olio sgocciolato | tonno al naturale | tonno in scatola
      Acciughe | alici | filetti di acciuga | acciughe sott'olio | filetti di acciughe sott'olio | alici sott'olio
      Olive nere | olive taggiasche
      Olive verdi
      Olive | olive denocciolate
      Capperi | capperi sotto sale | capperi dissalati {disp}
      Pesto | pesto alla genovese
      Latte di cocco {liq}
      Brodo vegetale | brodo {disp liq}
      Brodo di carne {disp liq}
      Brodo di pollo {disp liq}
      Dado vegetale | dado da brodo | dado {disp}
      Maionese {disp cuc=15}
      Ketchup {disp cuc=15}
      Senape {disp cuc=15}
      Marmellata | confettura`,
    'Farine, zucchero e dolci': `
      Farina 00 | farina | farina 0 | farina di grano tenero | farina bianca {disp cuc=10}
      Farina integrale {cuc=10}
      Farina Manitoba | manitoba {cuc=10}
      Farina di riso {cuc=10}
      Farina di mandorle | mandorle in polvere
      Farina di ceci
      Semola | semola rimacinata | semola di grano duro | semola rimacinata di grano duro
      Semolino
      Fecola di patate | fecola {disp cuc=10}
      Maizena | amido di mais {disp cuc=10}
      Zucchero | zucchero semolato | zucchero bianco {disp cuc=12}
      Zucchero di canna | zucchero canna {disp cuc=12}
      Zucchero a velo | zucchero velo {disp cuc=8}
      Miele | miele di acacia | miele millefiori {disp cuc=20}
      Lievito per dolci | lievito in polvere per dolci | lievito in polvere | lievito vanigliato {disp}
      Lievito di birra secco | lievito di birra disidratato | lievito secco di birra {disp}
      Lievito di birra
      Lievito istantaneo per salati | lievito istantaneo per torte salate
      Bicarbonato {disp}
      Vanillina {disp}
      Estratto di vaniglia | essenza di vaniglia {disp}
      Bacca di vaniglia | baccello di vaniglia | vaniglia
      Cacao amaro | cacao | cacao in polvere | cacao amaro in polvere {disp cuc=6}
      Cioccolato fondente
      Cioccolato al latte
      Cioccolato bianco
      Gocce di cioccolato | cioccolato gocce
      Gelatina in fogli | colla di pesce | fogli di gelatina
      Savoiardi
      Biscotti secchi | biscotti
      Nutella | crema di nocciole | crema alle nocciole
      Mandorle
      Nocciole
      Noci | gherigli di noci
      Pinoli
      Pistacchi
      Anacardi
      Uvetta | uva passa | uva sultanina
      Cocco rapè | farina di cocco | cocco grattugiato
      Caffè | caffè solubile {disp}`,
    'Olio, spezie e condimenti': `
      Olio extravergine d'oliva | olio | olio d'oliva | olio evo | olio extravergine | olio extra vergine di oliva | olio extra vergine | olio EVO {disp liq}
      Olio di semi | olio di semi di girasole | olio di semi di arachide | olio di arachidi | olio di girasole | olio per friggere {disp liq}
      Aceto | aceto di vino | aceto di vino bianco | aceto bianco {disp liq}
      Aceto balsamico {disp liq}
      Aceto di mele {disp liq}
      Salsa di soia | soia salsa {disp liq}
      Sale | sale fino | sale grosso | sale marino {disp}
      Pepe | pepe nero | pepe nero macinato | pepe nero in grani | pepe bianco {disp}
      Peperoncino | peperoncino in polvere | peperoncino secco {disp}
      Noce moscata {disp}
      Cannella | cannella in polvere | stecca di cannella {disp}
      Curry | curry in polvere {disp}
      Curcuma | curcuma in polvere {disp}
      Paprika | paprica | paprika dolce {disp}
      Paprika affumicata {disp}
      Cumino {disp}
      Coriandolo | coriandolo in polvere {disp}
      Zenzero in polvere {disp}
      Origano | origano secco {disp}
      Alloro | foglie di alloro {disp}
      Zafferano {disp}
      Chiodi di garofano {disp}
      Semi di cardamomo | cardamomo {disp}
      Anice stellato {disp}
      Garam masala {disp}
      Semi di finocchio {disp}
      Semi di sesamo | sesamo {disp}
      Semi di papavero {disp}
      Aglio in polvere {disp}`,
    'Surgelati': `
      Piselli | pisellini | piselli surgelati | pisellini surgelati
      Spinaci surgelati
      Minestrone surgelato
      Gelato`,
    'Bevande': `
      Vino bianco | vino bianco secco {disp liq}
      Vino rosso {disp liq}
      Vino | vino secco {disp liq}
      Birra {liq}
      Acqua frizzante | acqua gassata {liq}
      Marsala {disp liq}
      Rum {disp liq}
      Cognac | brandy {disp liq}
      Limoncello {disp liq}
      Prosecco | spumante {liq}`,
    'Altro': '',
  };
  const NOMI_REPARTI = Object.keys(REPARTI);

  // Parole che da sole bastano a scegliere il reparto quando la voce non è nel dizionario.
  const INDIZI = {
    'Frutta e verdura': 'insalata verdura frutta fungo germoglio erbe cavolo',
    'Pane e forno': 'panino tramezzino cracker taralli',
    'Carne': 'carne manzo suino bistecca costine spezzatino arrosto hamburger',
    'Pesce': 'pesce trota triglia acciuga gambero granchio scampi',
    'Latte, uova e formaggi': 'formaggio caciotta caciocavallo brie yogurt',
    'Salumi': 'salume lardo',
    'Pasta, riso e legumi': 'maccheroni noodles legumi cereali paccheri mezze ditalini vermicelli tagliolini trofie casarecce cavatelli conchiglie calamarata',
    'Scatolame e conserve': 'sottaceti cetriolini giardiniera',
    'Farine, zucchero e dolci': 'cioccolato biscotti lievito zuccherini confetti amaretti wafer semi',
    'Olio, spezie e condimenti': 'spezie aroma tabasco tahina',
    'Bevande': 'succo liquore',
    'Surgelati': 'surgelato congelato',
  };

  // Parti di un ingrediente che si compra intero: 6 tuorli = 6 uova.
  const PARTI = [
    { re: /^tuorl[oi]\b/, intero: 'uova', parte: 'tuorli' },
    { re: /^album[ei]\b/, intero: 'uova', parte: 'albumi' },
    ...['limone', 'arancia', 'lime'].flatMap((f) => {
      const r = { limone: 'limon[ei]', arancia: 'aranc(?:ia|e)', lime: 'lime' }[f];
      return [
        { re: new RegExp('^succo\\b.*\\b' + r + '\\b'), intero: f, parte: 'succo', resa: f === 'arancia' ? 80 : f === 'lime' ? 25 : 40 },
        { re: new RegExp('^(?:scorz[ae]|bucci[ae]|zest)\\b.*\\b' + r + '\\b'), intero: f, parte: 'scorza' },
      ];
    }),
  ];

  /* ---------- nomi ---------- */

  const STOP = new Set(
    'di d del dello della dell dei degli delle da dal dalla al allo alla all ai agli alle in con il lo la l i gli le un uno una per e tipo circa dop igp doc bio'.split(' ')
  );
  // Descrizioni che non cambiano che cosa si compra.
  const DESCRITTORI = new Set(
    ('medio media medi medie grande grandi piccolo piccola piccole piccoli fresco fresca freschi fresche freschissimo freschissime maturo maturi matura mature ' +
      'tritato tritata tritati tritate grattugiato grattugiata grattugiati macinato macinata sminuzzato affettato affettata tagliato tagliata tagliati tagliate ' +
      'pulito pulita puliti pulite lavato lavata lavate sbucciato sbucciata sbucciate sbucciati fuso morbido freddo fredda freddi caldo calda tiepido tiepida ' +
      'biologico biologica biologici biologiche setacciato setacciata sgocciolato sgocciolata sgocciolati scolato ammollati dissalati buono buona ottimo ottima qualita ' +
      'abbondante abbondanti intero intera interi intere extra liquido denocciolate sgusciate sgusciati tostate tostati').split(' ').map(radice)
  );
  const CARNI = /\b(carn|manz|suin|maial|vitell|poll|tacchin)/;
  const TAGLI =
    /\b(?:a temperatura ambiente|al netto\b.*|gia \b.*|di (?:buona|ottima) qualita|non trattat[oaie]|da grattugiare|a (?:cubetti|dadini|fette|fettine|listarelle|pezzi|pezzetti|rondelle|julienne|scaglie|striscioline|striscette|lamelle|tocchetti|bastoncini|bastoncino|piacere)|in (?:scaglie|pezzi|foglie|cubetti))\b/g;

  function radice(p) {
    if (p === 'pesca' || p === 'pesche') return 'pescafrutto';
    if (p.length <= 3) return p;
    let r = p.replace(/[aeiou]$/, '');
    if (r.length > 3) r = r.replace(/i$/, '');
    if (r.length > 3) r = r.replace(/h$/, '');
    return r;
  }

  function semplifica(s) {
    return String(s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function radici(s) {
    return s.split(' ').filter((p) => p && !STOP.has(p)).map(radice);
  }

  // "surgelati" e "in scatola" contano; l'ordine delle parole no.
  const chiaveDi = (lista) => [...new Set(lista)].sort().join(' ');

  const VOCI = new Map(); // chiave -> voce
  const PER_REPARTO = []; // { radici, reparto }
  for (const [reparto, testo] of Object.entries(REPARTI)) {
    for (const riga of testo.split('\n').map((x) => x.trim()).filter(Boolean)) {
      const opz = (riga.match(/\{([^}]*)\}/) || ['', ''])[1];
      const nomi = riga.replace(/\{[^}]*\}/, '').split('|').map((x) => x.trim());
      const voce = {
        key: chiaveDi(radici(semplifica(nomi[0]))),
        nome: nomi[0],
        reparto,
        disp: /\bdisp\b/.test(opz),
        liq: /\bliq\b/.test(opz),
        pz: +(opz.match(/pz=(\d+)/) || [0, 0])[1],
        cuc: +(opz.match(/cuc=(\d+)/) || [0, 0])[1],
      };
      for (const n of nomi) {
        const r = radici(semplifica(n));
        const k = chiaveDi(r);
        if (!VOCI.has(k)) VOCI.set(k, voce);
        PER_REPARTO.push({ radici: r, reparto });
      }
    }
  }
  for (const [reparto, parole] of Object.entries(INDIZI)) {
    for (const p of parole.split(' ')) PER_REPARTO.push({ radici: [radice(p)], reparto, indizio: true });
  }

  function cercaVoce(nome) {
    const pieno = semplifica(nome);
    const tagliato = pieno.replace(TAGLI, ' ').replace(/\s+/g, ' ').trim() || pieno;
    const carne = CARNI.test(tagliato);
    for (const testo of [pieno, tagliato]) {
      const v = VOCI.get(chiaveDi(radici(testo)));
      if (v) return { voce: v, key: v.key };
    }
    const tutte = radici(tagliato);
    const spoglie = tutte.filter((r) => !DESCRITTORI.has(r) || (r === 'macinat' && carne));
    const key = chiaveDi(spoglie.length ? spoglie : tutte);
    const v = VOCI.get(key);
    return v ? { voce: v, key: v.key } : { voce: null, key: key || pieno || String(nome) };
  }

  function indovinaReparto(nome) {
    const r = radici(semplifica(nome));
    if (r.some((x) => x === 'surgelat' || x === 'congelat')) return 'Surgelati';
    let migliore = null;
    for (const c of PER_REPARTO) {
      if (!c.radici.length || !c.radici.every((x) => r.includes(x))) continue;
      // più parole riconosciute vincono; a parità conta quella che viene prima nel nome
      const punti = c.radici.length * 100 - r.indexOf(c.radici[0]) - (c.indizio ? 0.5 : 0);
      if (!migliore || punti > migliore.punti) migliore = { punti, reparto: c.reparto };
    }
    return migliore ? migliore.reparto : 'Altro';
  }

  function eAcqua(nome) {
    const t = semplifica(nome);
    return /^acqua\b/.test(t) && !/frizzante|gassata|tonica|minerale|fiori|rose|cocco/.test(t);
  }

  /* ---------- quantità ---------- */

  const BASE = { kg: ['g', 1000], l: ['ml', 1000], cl: ['ml', 10], dl: ['ml', 100], cucchiaino: ['cucchiaio', 1 / 3] };
  const ML = { cucchiaio: 15, bicchiere: 200, tazza: 240 };
  // Queste dosi si prendono da una confezione che di solito c'è già.
  const PICCOLE = new Set(['cucchiaio', 'pizzico', 'goccia', 'manciata', 'noce', 'rametto', 'foglia', 'bustina', 'cubetto', 'filo', 'stecca']);
  const SOGLIA_DISPENSA = 60; // g o ml
  // Unità che si comprano solo intere.
  const NON_INTERE = new Set(['g', 'ml', 'cucchiaio', 'bicchiere', 'tazza']);

  function somma(g, unita, v) {
    g.somme[unita] = (g.somme[unita] || 0) + v;
  }

  function unisci(g) {
    const s = g.somme;
    const v = g.voce;
    if (!v) return;
    if (v.pz && s.g) { s[''] = (s[''] || 0) + s.g / v.pz; delete s.g; }
    if (v.liq) {
      if (s.g && (s.ml || s.cucchiaio)) { s.ml = (s.ml || 0) + s.g; delete s.g; }
      if (s.ml) for (const u of Object.keys(ML)) if (s[u]) { s.ml += s[u] * ML[u]; delete s[u]; }
    } else if (v.cuc && s.g && s.cucchiaio) {
      s.g += s.cucchiaio * v.cuc;
      delete s.cucchiaio;
    }
  }

  function testoQuantita(somme) {
    const ordine = Object.keys(somme).sort((a, b) => (a === 'g' || a === 'ml' ? -1 : 0) - (b === 'g' || b === 'ml' ? -1 : 0));
    return ordine
      .map((chiave) => {
        let [u, formato] = chiave.split('|');
        let v = somme[chiave];
        if (u === 'cucchiaio' && v < 1) { u = 'cucchiaino'; v *= 3; }
        else if (!NON_INTERE.has(u)) v = Math.ceil(v - 0.01);
        const t = I.format({ qty: v, unit: u || null, name: '' }, 1).qty;
        return formato ? t + ' ' + formato : t;
      })
      .join(' + ');
  }

  /* ---------- righe da leggere ---------- */

  const NUM = '(\\d+(?:[.,/]\\d+)?|un|una|uno|mezzo|mezza|due|tre)';
  const SUCCO_DI_N = new RegExp('^((?:il\\s+)?(?:succo|scorza|buccia|zest)(?:\\s+grattugiat[ao])?)\\s+di\\s+' + NUM + "(?:\\s+|['’])(.+)$", 'i');

  // Una riga può contenere più voci: "Sale e pepe q.b."
  function leggi(riga) {
    const m = String(riga).trim().match(SUCCO_DI_N);
    if (m) {
      const it = I.parseLine(`${m[2]} ${m[3]}`);
      if (it && it.qty != null && !it.unit) return [{ ...it, raw: riga, name: `${m[1]} di ${it.name}` }];
    }
    const it = I.parseLine(riga);
    if (!it || it.heading) return [];
    if (it.qty === null) {
      const pezzi = [it.name, it.note].filter(Boolean).join(', ').split(/\s*,\s*|\s+e\s+/i).map((x) => x.trim()).filter(Boolean);
      if (pezzi.length > 1 && pezzi.every((p) => cercaVoce(p).voce)) {
        return pezzi.map((p) => ({ ...it, name: p, note: '' }));
      }
    }
    return [it];
  }

  /* ---------- lista ----------
     selezione: [{ titolo, fattore, ingredienti }]   extra: ['2 l latte', ...]
     pref: { sempre: {chiave: nome}, reparti: {chiave: reparto} }                      */
  function genera(selezione, extra, pref) {
    const gruppi = new Map();
    const sempre = (pref && pref.sempre) || {};
    const reparti = (pref && pref.reparti) || {};

    function gruppo(nome) {
      const { voce, key } = cercaVoce(nome);
      let g = gruppi.get(key);
      if (!g) {
        const bello = voce ? voce.nome : nome.charAt(0).toUpperCase() + nome.slice(1);
        g = { key, voce, nome: bello, somme: {}, qb: false, manuale: false, righe: [], ricette: [] };
        gruppi.set(key, g);
      }
      return g;
    }

    function aggiungi(it, fattore, da, parti, manuale) {
      if (eAcqua(it.name)) return;
      const testo = semplifica(it.name);
      const p = PARTI.find((x) => x.re.test(testo));
      const quantita = it.qty == null ? null : (it.qtyMax != null ? it.qtyMax : it.qty) * fattore;

      let pezziInteri = null;
      if (p && quantita != null) {
        if (!it.unit) pezziInteri = quantita;
        else if (p.resa) {
          const [b, k] = BASE[it.unit] || [it.unit, 1];
          const ml = b === 'g' || b === 'ml' ? quantita * k : ML[b] ? quantita * k * ML[b] : null;
          if (ml != null) pezziInteri = ml / p.resa;
        }
      }
      // tuorli a peso restano una voce a parte; il resto va sull'ingrediente intero
      const suIntero = p && (pezziInteri != null || quantita == null || p.parte === 'scorza');
      const g = gruppo(suIntero ? p.intero : it.name);
      const f = I.format(it, fattore);
      g.righe.push({ da, testo: [f.qty, f.name.toLowerCase()].filter(Boolean).join(' ') + (f.note ? ', ' + f.note : '') });
      if (da && !g.ricette.includes(da)) g.ricette.push(da);
      if (manuale) g.manuale = true;

      if (quantita == null || quantita <= 0) g.qb = true;
      else if (suIntero) {
        const k = parti.get(g) || {};
        k[p.parte] = (k[p.parte] || 0) + (pezziInteri != null ? pezziInteri : 1);
        parti.set(g, k);
      } else {
        const [b, k] = BASE[it.unit] || [it.unit || '', 1];
        const formato = (it.note || '').match(/^da \d+(?:[.,]\d+)? ?(?:g|gr|kg|ml|l|cl|dl)\b/i);
        somma(g, formato && b !== 'g' && b !== 'ml' ? b + '|' + formato[0] : b, quantita * k);
      }
    }

    for (const r of selezione || []) {
      const parti = new Map();
      for (const riga of r.ingredienti || []) for (const it of leggi(riga)) aggiungi(it, r.fattore || 1, r.titolo, parti, false);
      // Nella stessa ricetta tuorli e albumi (o succo e scorza) vengono dagli stessi pezzi.
      for (const [g, k] of parti) somma(g, '', Math.max(...Object.values(k)));
    }
    for (const riga of extra || []) {
      const parti = new Map();
      for (const it of leggi(riga)) aggiungi(it, 1, '', parti, true);
      for (const [g, k] of parti) somma(g, '', Math.max(...Object.values(k)));
    }

    const voci = [...gruppi.values()].map((g) => {
      unisci(g);
      const unita = Object.keys(g.somme);
      const soloPiccole =
        unita.length > 0 &&
        unita.every((u) => PICCOLE.has(u) || ((u === 'g' || u === 'ml') && g.somme[u] <= SOGLIA_DISPENSA) || (u === 'bicchiere' && g.voce && g.voce.disp && g.somme[u] <= 1));
      return {
        key: g.key,
        nome: g.nome,
        qta: testoQuantita(g.somme),
        reparto: NOMI_REPARTI.includes(reparti[g.key]) ? reparti[g.key] : g.voce ? g.voce.reparto : indovinaReparto(g.nome),
        dispensa: !g.manuale && (!unita.length || !!(g.voce && g.voce.disp && soloPiccole)),
        sempre: Object.prototype.hasOwnProperty.call(sempre, g.key),
        righe: g.righe,
        ricette: g.ricette,
      };
    });
    return voci.sort((a, b) => NOMI_REPARTI.indexOf(a.reparto) - NOMI_REPARTI.indexOf(b.reparto) || a.nome.localeCompare(b.nome, 'it'));
  }

  return { genera, cercaVoce, indovinaReparto, NOMI_REPARTI };
});

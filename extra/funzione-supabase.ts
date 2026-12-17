// Funzione Supabase "leggi-ricetta": legge la pagina di una ricetta per conto del Ricettario.
// - risponde solo alle richieste che arrivano dal sito del Ricettario;
// - di una pagina restituisce solo i dati strutturati (JSON-LD) e titolo/foto, non la pagina intera;
// - non usa il database né le chiavi del progetto.
const ORIGINI = ["https://alessandropalis097-png.github.io"];
const MAX_PAGINA = 6_000_000;
const MAX_FOTO = 8_000_000;

function ipPrivato(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/i, "");
  const m = v4.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = +m[1], b = +m[2];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19));
  }
  return !/^[23]/.test(ip); // IPv6: solo indirizzi pubblici
}

// Solo siti pubblici con un vero nome di dominio.
async function indirizzoAmmesso(u: URL): Promise<boolean> {
  const h = u.hostname.toLowerCase();
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) return false;
  if (!/^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/.test(h) || /\.(local|internal|localhost|lan|home|arpa)$/.test(h)) return false;
  if (/(^|\.)supabase\.(co|com|in|red)$/.test(h)) return false;
  try {
    const ip = await Deno.resolveDns(h, "A");
    if (ip.some(ipPrivato)) return false;
  } catch { /* se il nome non esiste fallirà la richiesta */ }
  return true;
}

async function scarica(partenza: URL): Promise<Response | null> {
  let u = partenza;
  for (let i = 0; i < 5; i++) {
    if (!(await indirizzoAmmesso(u))) return null;
    const r = await fetch(u, {
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; RicettarioPersonale/1.0)",
        "Accept-Language": "it-IT,it;q=0.9,en;q=0.5",
        "Accept": "text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5",
      },
    });
    const dove = r.headers.get("Location");
    if (r.status < 300 || r.status >= 400 || !dove) return r;
    await r.body?.cancel();
    u = new URL(dove, u);
  }
  return null;
}

async function leggi(r: Response, max: number): Promise<Uint8Array | null> {
  const pezzi: Uint8Array[] = [];
  let tot = 0;
  if (!r.body) return null;
  for await (const p of r.body) {
    tot += p.length;
    if (tot > max) return null;
    pezzi.push(p);
  }
  const out = new Uint8Array(tot);
  let i = 0;
  for (const p of pezzi) { out.set(p, i); i += p.length; }
  return out;
}

Deno.serve(async (req: Request) => {
  const origine = req.headers.get("Origin") ?? "";
  if (!ORIGINI.includes(origine)) return new Response("Non consentito", { status: 403 });
  const cors = { "Access-Control-Allow-Origin": origine, "Vary": "Origin" };
  const errore = (status: number, testo: string) => new Response(testo, { status, headers: cors });

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: { ...cors, "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "*" } });
  }
  if (req.method !== "GET") return errore(405, "Metodo non valido");

  const q = new URL(req.url).searchParams;
  if (q.has("prova")) return new Response("ok", { headers: cors });

  let u: URL;
  try { u = new URL(q.get("url") ?? ""); } catch { return errore(400, "Indirizzo non valido"); }

  try {
    const r = await scarica(u);
    if (!r) return errore(400, "Indirizzo non ammesso");
    if (!r.ok) { await r.body?.cancel(); return errore(502, "Il sito ha risposto " + r.status); }
    const tipo = (r.headers.get("Content-Type") ?? "").toLowerCase();

    if (/^image\/(jpeg|jpg|png|webp|gif|avif)/.test(tipo)) {
      const dati = await leggi(r, MAX_FOTO);
      return dati ? new Response(dati, { headers: { ...cors, "Content-Type": tipo.split(";")[0] } }) : errore(413, "Foto troppo grande");
    }
    if (!/html/.test(tipo)) { await r.body?.cancel(); return errore(415, "Non è una pagina"); }

    const dati = await leggi(r, MAX_PAGINA);
    if (!dati) return errore(413, "Pagina troppo grande");
    const prova = new TextDecoder("latin1").decode(dati.subarray(0, 3000));
    const set = (tipo.match(/charset=["']?([\w-]+)/) ?? prova.match(/<meta[^>]+charset=["']?([\w-]+)/i) ?? [])[1] ?? "utf-8";
    let html: string;
    try { html = new TextDecoder(set).decode(dati); } catch { html = new TextDecoder().decode(dati); }

    const ld = html.match(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script\s*>/gi) ?? [];
    const meta = html.match(/<meta\b[^>]*og:(?:title|image)["'][^>]*>/gi) ?? [];
    return new Response("<!-- dati della ricetta letti dalla pagina originale -->\n" + meta.join("\n") + "\n" + ld.join("\n"), {
      headers: { ...cors, "Content-Type": "text/plain; charset=utf-8" },
    });
  } catch {
    return errore(502, "Pagina non raggiungibile");
  }
});

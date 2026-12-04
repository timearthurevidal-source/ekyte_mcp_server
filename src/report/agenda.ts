/**
 * Página de publicações do cliente: o que está agendado e o que já foi publicado, com busca.
 *
 *   GET /agenda/:workspaceId?s=<mesma assinatura do relatório>[&dias=90]
 *
 * Usa os mesmos dados do relatório (publicações das tarefas no eKyte) e olha
 * cada canal (ctcTaskFormChannel: rede, publicationDateStart, status, postUrl):
 * - Agendados: canal com data de hoje em diante e ainda não publicado.
 * - Publicados: canal com status 3 ou postUrl, nos últimos `dias` (padrão 90).
 * Publicação sem nenhum canal não entra em nenhuma lista. Marca e cores vêm de brands.ts.
 */

import { KIND_LABEL, Piece, Slot, WorkspaceReport, sign } from "../services/publications.js";
import { Brand, brandFor } from "./brands.js";

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function jsonForScript(v: unknown): string {
  return JSON.stringify(v)
    .replace(/</g, "\\u003c")
    .split(String.fromCharCode(0x2028)).join("\\u2028")
    .split(String.fromCharCode(0x2029)).join("\\u2029");
}

function logo(url: string | undefined, b: Brand, cls: string): string {
  return url ? `<img src="${esc(url)}" alt="${esc(b.nomeCompleto)}">` : `<span class="${cls}">${esc(b.nomeCompleto)}</span>`;
}

/** Contraste WCAG entre duas cores #rrggbb (1 a 21). */
function contraste(a: string, b: string): number {
  const lum = (h: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
    if (!m) return 0;
    const n = parseInt(m[1], 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Hoje no horário de Brasília (AAAA-MM-DD). */
function hojeBR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export interface AgendaItem {
  d: string;      // AAAA-MM-DD
  h: string;      // HH:MM ou ""
  t: string;      // título da peça
  k: string;      // tipo (carrossel, estatico…)
  f: string;      // nome do formato no eKyte
  n: string[];    // redes
  i: string;      // capa (miniatura assinada)
  m: Midia[];     // todas as imagens/vídeos da publicação, para o visualizador
  ta: string;     // tarefa
  l: string;      // legenda
  u?: Record<string, string>; // link do post por rede (publicados)
  z?: string;     // baixar todos os arquivos (.zip), quando há mais de um
}

/** Quantos dias para trás a lista de publicados mostra, por padrão. */
export const PUBLICADOS_DIAS = 90;

/** Um arquivo no visualizador: imagem (i miniatura, g grande) ou vídeo (v arquivo, i quadro de capa); b baixa o original. */
export interface Midia {
  i: string;
  g?: string;
  v?: string;
  b: string;
}

/** Máximo de arquivos num "Baixar tudo" (.zip). */
export const MAX_ZIP = 40;

/** Link para baixar o arquivo original, com o nome que ele tem no eKyte. */
export function linkBaixar(id: number, video: boolean, nome?: string): string {
  const k = video ? "v" : "i";
  return `/relatorio/baixar/${id}?s=${sign(k, id)}&k=${k}${nome ? `&n=${encodeURIComponent(nome)}` : ""}`;
}

/** Link para baixar todos os arquivos de uma publicação num .zip. Lista: "i123,v456". */
export function linkBaixarTudo(files: { id: number; video: boolean }[], titulo: string): string {
  const lista = files.slice(0, MAX_ZIP).map((f) => `${f.video ? "v" : "i"}${f.id}`).join(",");
  return `/relatorio/baixar-tudo?a=${lista}&s=${sign("i", `zip:${lista}`)}&n=${encodeURIComponent(titulo.slice(0, 80))}`;
}

function midiasDaPeca(p: Piece): Midia[] {
  const files = p.media && p.media.length
    ? p.media
    : [
        ...(p.videoId ? [{ id: p.videoId, video: true }] : []),
        ...(p.imageId ? [{ id: p.imageId, video: false }] : []),
      ];
  return files.map((f) => {
    const name = "name" in f ? (f as { name?: string }).name : undefined;
    const b = linkBaixar(f.id, f.video, name);
    if (f.video) {
      const s = sign("v", f.id);
      return { i: `/relatorio/vthumb/${f.id}?s=${s}`, v: `/relatorio/video/${f.id}?s=${s}`, b };
    }
    const s = sign("i", f.id);
    return { i: `/relatorio/img/${f.id}?s=${s}`, g: `/relatorio/img/${f.id}?s=${s}&g=1`, b };
  });
}

/** Soma dias a uma data AAAA-MM-DD. */
export function somaDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Minutos desde a meia-noite ("" = sem horário). */
function minutos(h: string): number | null {
  const m = /^(\d\d):(\d\d)$/.exec(h);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Diferença máxima, em minutos, para canais da mesma publicação contarem como o mesmo horário. */
const MESMO_HORARIO_MIN = 15;

/**
 * Agrupa os canais de cada publicação em itens: a mesma publicação no mesmo dia e horário
 * (até 15 minutos de diferença entre as redes, como 11:10 no Facebook e 11:11 no Instagram)
 * vira um item só, com as redes juntas e o horário mais cedo.
 */
function agrupar(pieces: Piece[], quer: (s: Slot) => boolean): AgendaItem[] {
  const out: AgendaItem[] = [];
  for (const p of pieces) {
    const slots = (p.slots ?? []).filter(quer).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    if (!slots.length) continue;
    const m = midiasDaPeca(p);
    // Capa: a imagem da capa do eKyte, senão o primeiro arquivo da publicação.
    const thumb = p.imageId
      ? `/relatorio/img/${p.imageId}?s=${sign("i", p.imageId)}`
      : m[0]?.i ?? "";
    const files = p.media && p.media.length ? p.media : [];
    const z = files.length > 1 ? linkBaixarTudo(files, p.title) : undefined;
    const base = { t: p.title, k: p.kind, f: p.format, i: thumb, m, ta: p.taskTitle, l: p.caption ?? "", z };
    const daPeca: AgendaItem[] = [];
    for (const s of slots) {
      const ms = minutos(s.time);
      let hit = daPeca.find((it) => {
        if (it.d !== s.date) return false;
        const mi = minutos(it.h);
        return mi === null || ms === null ? mi === ms : Math.abs(mi - ms) <= MESMO_HORARIO_MIN;
      });
      if (!hit) {
        hit = { ...base, d: s.date, h: s.time, n: [] };
        daPeca.push(hit);
      }
      if (s.network && !hit.n.includes(s.network)) hit.n.push(s.network);
      if (s.postUrl) (hit.u ??= {})[s.network || "Post"] ??= s.postUrl;
    }
    out.push(...daPeca);
  }
  for (const it of out) {
    it.n.sort(ordemRede);
    // Botões "Ver no …" na mesma ordem das redes.
    if (it.u) it.u = Object.fromEntries(Object.entries(it.u).sort(([a], [b]) => ordemRede(a, b)));
  }
  return out;
}

/** Instagram primeiro, depois Facebook, depois as outras em ordem alfabética. */
function ordemRede(a: string, b: string): number {
  const peso = (r: string) => (/instagram/i.test(r) ? 0 : /facebook/i.test(r) ? 1 : 2);
  return peso(a) - peso(b) || a.localeCompare(b);
}

/** Itens agendados no eKyte (canal com data), não publicados, de hoje em diante, do mais próximo ao mais distante. */
export function agendaItems(pieces: Piece[], hoje = hojeBR()): AgendaItem[] {
  // Só entra o que tem rede agendada na parte de publicação do eKyte (ctcTaskFormChannel).
  // Publicação sem canal não aparece.
  return agrupar(pieces, (s) => !s.published && s.date >= hoje).sort(
    (a, b) => a.d.localeCompare(b.d) || (a.h || "99").localeCompare(b.h || "99") || a.t.localeCompare(b.t)
  );
}

/** Itens publicados (status 3 ou link do post) nos últimos `dias`, do mais recente ao mais antigo. */
export function publicadosItems(pieces: Piece[], hoje = hojeBR(), dias = PUBLICADOS_DIAS): AgendaItem[] {
  const desde = somaDias(hoje, -(dias - 1));
  return agrupar(pieces, (s) => s.published && s.date >= desde && s.date <= hoje).sort(
    (a, b) => b.d.localeCompare(a.d) || (b.h || "").localeCompare(a.h || "") || a.t.localeCompare(b.t)
  );
}


export function renderAgendaPage(r: WorkspaceReport, opts: { refreshHref: string; dias?: number }): string {
  const b = brandFor(r.workspaceId, r.workspaceName);
  const c = b.cores;
  const fontStack = `"${b.fonte}",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`;
  const hoje = hojeBR();
  const dias = opts.dias && opts.dias > 0 ? Math.min(Math.round(opts.dias), 730) : PUBLICADOS_DIAS;
  const data = {
    hoje,
    dias,
    kinds: KIND_LABEL,
    itens: agendaItems(r.pieces, hoje),
    pub: publicadosItems(r.pieces, hoje, dias),
  };
  const gerado = new Date(r.generatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "long", timeStyle: "short" });
  const nome = b.nomeCompleto || r.workspaceName;
  const destaqueNaMarca = contraste(c.agendada, c.marca) >= 3 ? c.agendada : "rgba(255,255,255,.75)";

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Publicações · ${esc(nome)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${b.fonteUrl ? `<link rel="stylesheet" href="${b.fonteUrl}">` : ""}
<style>
:root{
  --marca:${c.marca}; --marca-escura:${c.marcaEscura}; --marca-clara:${c.marcaClara}; --marca-linha:${c.marcaLinha};
  --destaque:${c.agendada}; --publicada:${c.publicada};
  --tinta:${c.tinta}; --cinza:${c.cinza}; --linha:${c.linha}; --fundo:${c.fundo}; --branco:#ffffff;
  --c-carrossel:${c.carrossel}; --c-estatico:${c.estatico}; --c-video:${c.video}; --c-email:${c.email}; --c-artigo:${c.artigo};
  --font:${fontStack};
  color-scheme:light;
}
*{box-sizing:border-box}
html,body{overflow-x:hidden}
body{margin:0;font-family:var(--font);color:var(--tinta);background:var(--fundo);font-size:15px;line-height:1.5;-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}
a{color:var(--marca)}
button,input{font:inherit;color:inherit}
.wrap{max-width:980px;margin:0 auto;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
[hidden]{display:none!important}
:focus-visible{outline:3px solid var(--destaque);outline-offset:2px}
mark{background:color-mix(in srgb,var(--destaque) 22%,transparent);color:inherit;border-radius:3px;padding:0 1px}

.top{background:var(--branco);border-bottom:1px solid var(--linha)}
.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-block:14px}
.top img{height:${b.logoAltura?.topo ?? 36}px;width:auto${b.logoTopoFiltro ? `;filter:${b.logoTopoFiltro}` : ""}}
.top .meta{font-size:13px;color:var(--cinza);text-align:right;line-height:1.35;min-width:0}
.top .meta b{display:block;color:var(--tinta);font-weight:600;font-size:14px}
.top .meta a{font-weight:600;text-decoration:none}
.marca-txt{font-weight:800;font-size:20px;letter-spacing:-.01em;color:var(--tinta)}

.intro{background:linear-gradient(180deg,var(--marca-clara),var(--fundo));padding-block:34px 18px}
.eyebrow{font-size:12.5px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--cinza)}
h1{font-size:clamp(28px,4.4vw,42px);line-height:1.1;font-weight:800;letter-spacing:-.02em;margin:10px 0 8px;text-wrap:balance}
#resumo{color:var(--cinza);font-size:17px;max-width:62ch;margin:0}
#resumo b{color:var(--tinta)}

.proxima{margin-top:20px;background:var(--marca);color:#fff;border-radius:18px;padding:18px 20px;display:flex;gap:18px;align-items:center}
.proxima .quando{min-width:0}
.proxima .rot{font-size:12px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:${destaqueNaMarca}}
.proxima .data{font-size:22px;font-weight:700;line-height:1.2;margin-top:2px}
.proxima .tit{font-size:14.5px;opacity:.85;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.proxima img{width:64px;height:64px;object-fit:cover;border-radius:12px;flex:none;background:rgba(255,255,255,.08)}

.abas{display:flex;gap:6px;margin-top:22px;border-bottom:1px solid var(--linha)}
.aba{background:none;border:0;border-bottom:3px solid transparent;padding:10px 4px 9px;margin-right:18px;font-size:16px;font-weight:600;color:var(--cinza);cursor:pointer;display:inline-flex;align-items:center;gap:8px;margin-bottom:-1px}
.aba:hover{color:var(--tinta)}
.aba[aria-selected=true]{color:var(--tinta);border-bottom-color:var(--marca)}
.aba .n{font-size:12.5px;font-weight:700;min-width:24px;text-align:center;border-radius:999px;padding:1px 8px;background:var(--linha);color:var(--tinta);font-variant-numeric:tabular-nums}
.aba[aria-selected=true] .n{background:var(--marca);color:#fff}

.filtros{position:sticky;top:0;z-index:10;background:${c.filtrosFundo};backdrop-filter:blur(8px);border-bottom:1px solid var(--linha)}
.filtros .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding-block:12px}
.busca{position:relative;flex:1 1 300px;min-width:min(100%,300px);max-width:440px}
.busca svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:18px;height:18px;color:var(--cinza);pointer-events:none}
.busca input{width:100%;border:1px solid var(--linha);background:var(--branco);border-radius:999px;padding:8px 38px 8px 38px;font-size:14.5px;outline:none;-webkit-appearance:none;appearance:none}
.busca input::-webkit-search-cancel-button{display:none}
.busca input:focus{border-color:var(--marca);box-shadow:0 0 0 3px color-mix(in srgb,var(--marca) 15%,transparent)}
.busca .limpar{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:28px;height:28px;border:0;border-radius:50%;background:var(--linha);cursor:pointer;font-size:16px;line-height:1;display:grid;place-items:center}
.grupo{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.grupo > .rot{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--cinza);margin-right:2px}
.chip{border:1px solid var(--linha);background:var(--branco);padding:6px 12px;border-radius:999px;font-size:13.5px;cursor:pointer}
.chip:hover{border-color:var(--marca)}
.chip[aria-pressed=true]{background:var(--marca);border-color:var(--marca);color:#fff}
#contagem{width:100%;font-size:13.5px;color:var(--cinza);margin:0}
#contagem b{color:var(--tinta)}

main{padding-block:8px 40px}
.dia{margin-top:26px}
.dia-cab{display:flex;align-items:baseline;gap:10px;padding-bottom:8px;border-bottom:1px solid var(--linha);margin-bottom:10px}
.dia-cab h2{font-size:18px;font-weight:700;margin:0}
.dia-cab .tag{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;background:var(--destaque);color:#fff;border-radius:999px;padding:2px 9px}
.dia-cab .qtd{margin-left:auto;font-size:13px;color:var(--cinza)}
.item{display:grid;grid-template-columns:72px 96px minmax(0,1fr);gap:16px;align-items:center;background:var(--branco);border:1px solid var(--linha);border-radius:14px;padding:12px 14px;margin-bottom:8px}
.item.abre{cursor:pointer;transition:border-color .15s,box-shadow .15s}
.item.abre:hover{border-color:var(--marca);box-shadow:0 4px 18px rgba(0,0,0,.06)}
.capa{position:relative;width:96px;height:120px;border-radius:10px;overflow:hidden;background:var(--marca-clara)}
.capa img{width:100%;height:100%;object-fit:cover}
.capa .selo{position:absolute;left:6px;bottom:6px;background:rgba(0,0,0,.62);color:#fff;font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 8px;display:inline-flex;align-items:center;gap:4px}
.capa .play{position:absolute;inset:0;display:grid;place-items:center}
.capa .play span{width:36px;height:36px;border-radius:50%;background:rgba(0,0,0,.55);display:grid;place-items:center}
.capa .play span::before{content:"";border-left:12px solid #fff;border-top:8px solid transparent;border-bottom:8px solid transparent;margin-left:3px}
.acoes{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin-top:8px}
.ver{font-size:12.5px;font-weight:600;color:var(--marca)}
.post{display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;text-decoration:none;background:var(--marca);color:#fff;border-radius:999px;padding:5px 12px;white-space:nowrap}
.post:hover{background:var(--marca-escura);filter:brightness(1.2)}
.post svg{width:12px;height:12px}

#visor{position:fixed;inset:0;z-index:50;background:rgba(10,11,12,.97);display:flex;flex-direction:column}
#visor .barra{display:flex;align-items:center;gap:12px;padding:12px 16px;color:#fff}
#visor .barra .tit{flex:1;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#visor .barra .sub{font-size:13px;opacity:.7;font-weight:400}
#visor button{background:rgba(255,255,255,.12);border:0;color:#fff;border-radius:999px;cursor:pointer;display:grid;place-items:center}
#visor button:hover{background:rgba(255,255,255,.22)}
#v-fechar{width:40px;height:40px;font-size:22px;line-height:1;flex:none}
#visor .barra .tit{order:0} #visor .baixar{order:2} #v-fechar{order:3}
#visor .baixar{display:inline-flex;align-items:center;gap:6px;flex:none;height:40px;padding:0 14px;border-radius:999px;background:rgba(255,255,255,.12);color:#fff;text-decoration:none;font-size:13.5px;font-weight:600;white-space:nowrap}
#visor .baixar:hover{background:rgba(255,255,255,.22)}
#visor .baixar svg,.dl svg{width:15px;height:15px}
.dl{display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;color:var(--marca);text-decoration:none;border:1px solid var(--linha);border-radius:999px;padding:4px 11px;white-space:nowrap;background:var(--branco)}
.dl:hover{border-color:var(--marca)}
#visor .palco{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;gap:12px;padding:0 12px 12px}
#visor .midia{flex:1;min-width:0;height:100%;display:flex;align-items:center;justify-content:center}
#visor .midia img,#visor .midia video{max-width:100%;max-height:100%;border-radius:8px;object-fit:contain;background:#000}
.seta{width:44px;height:44px;font-size:22px;flex:none}
#visor .pontos{display:flex;justify-content:center;gap:6px;padding:0 0 12px}
#visor .pontos i{width:7px;height:7px;border-radius:50%;background:rgba(255,255,255,.3)}
#visor .pontos i.on{background:#fff}
#v-leg{color:rgba(255,255,255,.82);font-size:13.5px;line-height:1.45;white-space:pre-line;max-height:18vh;overflow:auto;padding:0 16px 16px;max-width:760px;margin:0 auto;width:100%}
.hora{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.hora.sem{font-size:12.5px;font-weight:600;color:var(--cinza);line-height:1.25}
.thumb{width:56px;height:56px;border-radius:10px;object-fit:cover;background:var(--marca-clara)}
.thumb.vazia{position:relative;overflow:hidden}
.thumb.vazia::after{content:"";position:absolute;inset:0;background:var(--tc);opacity:.22}
.info{min-width:0}
.info .tit{font-weight:600;font-size:15px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.info .leg{font-size:13.5px;color:var(--cinza);line-height:1.4;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.info .det{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center}
.tipo{font-size:12px;font-weight:600;border-radius:6px;padding:2px 8px;color:#fff}
.rede{font-size:12px;border:1px solid var(--linha);border-radius:6px;padding:1px 8px;color:var(--cinza)}
.vazio{background:var(--branco);border:1px dashed var(--linha);border-radius:16px;padding:40px 20px;text-align:center;color:var(--cinza);margin-top:26px;overflow-wrap:anywhere}
.vazio b{display:block;color:var(--tinta);font-size:17px;margin-bottom:4px}
.vazio .chip{margin-top:14px}

footer{background:var(--marca-escura);color:${c.rodapeTexto};margin-top:24px}
footer .wrap{display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;align-items:center;padding-block:28px}
footer img{height:${b.logoAltura?.rodape ?? 32}px;width:auto;margin-bottom:8px}
footer .marca-txt{color:#fff}
footer p{margin:0;font-size:13.5px}
footer .dir{font-size:13px;text-align:right}

@media (max-width:640px){
  .top .meta{font-size:12px}
  .item{grid-template-columns:52px 76px minmax(0,1fr);gap:10px;padding:10px}
  .capa{width:76px;height:95px}
  .seta{position:absolute;top:50%;transform:translateY(-50%);z-index:2;background:rgba(0,0,0,.45)!important}
  #v-ant{left:8px} #v-prox{right:8px}
  #visor .palco{position:relative;padding:0 0 12px}
  #visor .barra{flex-wrap:wrap}
  #v-fechar{order:1}
  #visor .barra .tit{flex-basis:calc(100% - 52px)}
  #visor .baixar .txt-longo{display:none}
  .hora{font-size:17px}
  .filtros{position:static}
  .busca{flex-basis:100%;max-width:none}
  .dia-cab{flex-wrap:wrap}
  .dia-cab .qtd{display:none}
  .dia-cab h2{font-size:16.5px}
  .proxima img{display:none}
  .aba{margin-right:10px;font-size:15px}
  footer .dir{text-align:left}
}
@media print{
  .filtros,.top .meta a,.abas{display:none}
  .item{break-inside:avoid}
}
</style>
</head>
<body>
<header class="top"><div class="wrap">
  ${logo(b.logoClara, b, "marca-txt")}
  <div class="meta"><b>Publicações</b>Dados do eKyte · ${esc(gerado)} · <a href="${esc(opts.refreshHref)}">atualizar agora</a></div>
</div></header>

<section class="intro"><div class="wrap">
  <div class="eyebrow">Arthur &amp; Vidal para ${esc(nome)}</div>
  <h1 id="titulo">O que vai ao ar nos próximos dias</h1>
  <p id="resumo"></p>
  <div class="proxima" id="proxima" hidden></div>
  <div class="abas" role="tablist" aria-label="Listas">
    <button type="button" class="aba" role="tab" id="aba-ag" aria-controls="lista" data-aba="ag">Agendados <span class="n" id="n-ag">0</span></button>
    <button type="button" class="aba" role="tab" id="aba-pub" aria-controls="lista" data-aba="pub">Publicados <span class="n" id="n-pub">0</span></button>
  </div>
</div></section>

<nav class="filtros" aria-label="Busca e filtros"><div class="wrap">
  <div class="busca" role="search">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input type="search" id="q" placeholder="Buscar por título, legenda ou rede" aria-label="Buscar publicações" autocomplete="off" enterkeyhint="search">
    <button type="button" class="limpar" id="q-limpar" aria-label="Limpar busca" hidden>×</button>
  </div>
  <div class="grupo" id="f-periodo"><span class="rot">Período</span></div>
  <div class="grupo" id="f-rede"><span class="rot">Rede</span></div>
  <p id="contagem" aria-live="polite" hidden></p>
</div></nav>

<main class="wrap" id="lista" role="tabpanel" aria-live="polite"></main>

<div id="visor" hidden role="dialog" aria-modal="true" aria-labelledby="v-tit">
  <div class="barra"><div class="tit" id="v-tit"></div><button type="button" id="v-fechar" aria-label="Fechar">×</button>
    <a class="baixar" id="v-baixar" href="#" download><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg><span>Baixar<span class="txt-longo"> este arquivo</span></span></a>
    <a class="baixar" id="v-zip" href="#" download hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg><span>Baixar tudo<span class="txt-longo"> (.zip)</span></span></a>
  </div>
  <div class="palco">
    <button type="button" class="seta" id="v-ant" aria-label="Anterior">‹</button>
    <div class="midia" id="v-midia"></div>
    <button type="button" class="seta" id="v-prox" aria-label="Próxima">›</button>
  </div>
  <div class="pontos" id="v-pontos"></div>
  <div id="v-leg"></div>
</div>

<footer><div class="wrap">
  <div>${logo(b.logoEscura, b, "marca-txt")}<p>${esc(b.assinatura)}</p></div>
  <div class="dir">Publicações lidas do eKyte e atualizadas automaticamente.<br>Horários de Brasília.</div>
</div></footer>

<script>
var D=${jsonForScript(data)};
var COR={carrossel:"var(--c-carrossel)",estatico:"var(--c-estatico)",video:"var(--c-video)",email:"var(--c-email)",artigo:"var(--c-artigo)"};
var LISTAS={ag:D.itens,pub:D.pub};
var estado={aba:location.hash==="#publicados"?"pub":"ag",dias:0,rede:"",q:""};
var BAIXA='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg>';
var SETA='<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 2h6v6M10 2 3 9"/></svg>';
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function dt(iso){var p=iso.split("-");return new Date(+p[0],+p[1]-1,+p[2])}
function somaDias(iso,n){var d=dt(iso);d.setDate(d.getDate()+n);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
var AMANHA=somaDias(D.hoje,1),ONTEM=somaDias(D.hoje,-1);
function nomeDia(iso){var s=dt(iso).toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"});return s.charAt(0).toUpperCase()+s.slice(1)}
function curto(iso){return dt(iso).toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"}).replace(".","")}
function relativo(iso){return iso===D.hoje?"Hoje":iso===AMANHA?"Amanhã":iso===ONTEM?"Ontem":""}
function plural(n,s,p){return n+" "+(n===1?s:p)}

/* Busca sem acento e sem diferenciar maiúsculas. dobra() guarda, para cada letra do texto dobrado, a posição no original. */
function dobraLetra(ch){return ch.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase()}
function dobra(s){s=String(s||"");var t="",pos=[];for(var i=0;i<s.length;i++){var f=dobraLetra(s[i]);for(var j=0;j<f.length;j++){t+=f[j];pos.push(i)}}return{t:t,pos:pos}}
function termos(q){return dobra(q).t.split(/\\s+/).filter(Boolean)}
function texto(it){return dobra(it.t+" \\n "+it.l+" \\n "+it.n.join(" ")).t}
LISTAS.ag.concat(LISTAS.pub).forEach(function(it){it._b=texto(it)});
function casa(it,ts){for(var i=0;i<ts.length;i++)if(it._b.indexOf(ts[i])<0)return false;return true}
/* Marca os termos no texto original (com acentos). corte>0: mostra só um trecho em volta do primeiro termo encontrado. */
function realca(s,ts,corte){
  s=String(s||"");if(!ts.length){return esc(corte?s.slice(0,corte):s)}
  var d=dobra(s),marcas=[];
  ts.forEach(function(t){var k=d.t.indexOf(t);while(k>=0){marcas.push([d.pos[k],d.pos[k+t.length-1]+1]);k=d.t.indexOf(t,k+t.length)}});
  marcas.sort(function(a,b){return a[0]-b[0]});
  var ini=0,fim=s.length;
  if(corte){var c=marcas.length?marcas[0][0]:0;if(c>48)ini=c-24;fim=Math.min(s.length,ini+corte)}
  var h=ini>0?"…":"",p=ini;
  marcas.forEach(function(m){if(m[0]<p||m[0]>=fim)return;h+=esc(s.slice(p,m[0]))+"<mark>"+esc(s.slice(m[0],Math.min(m[1],fim)))+"</mark>";p=Math.min(m[1],fim)});
  return h+esc(s.slice(p,fim))+(fim<s.length?"…":"");
}

var redes=[];LISTAS.ag.concat(LISTAS.pub).forEach(function(it){it.n.forEach(function(r){if(redes.indexOf(r)<0)redes.push(r)})});redes.sort();
function chip(cont,rot,ativo,fn){var b=document.createElement("button");b.className="chip";b.type="button";b.textContent=rot;b.setAttribute("aria-pressed",ativo?"true":"false");b.onclick=fn;cont.appendChild(b);return b}
function montaFiltros(){
  var fp=document.getElementById("f-periodo"),fr=document.getElementById("f-rede");
  [].slice.call(fp.querySelectorAll(".chip")).concat([].slice.call(fr.querySelectorAll(".chip"))).forEach(function(x){x.remove()});
  var tudo=estado.aba==="pub"?"Últimos "+D.dias+" dias":"Tudo";
  [[7,"7 dias"],[30,"30 dias"],[0,tudo]].forEach(function(p){if(p[0]&&estado.aba==="pub"&&p[0]>=D.dias)return;chip(fp,p[1],estado.dias===p[0],function(){estado.dias=p[0];montaFiltros();render()})});
  if(redes.length<2){fr.hidden=true;return}
  chip(fr,"Todas",estado.rede==="",function(){estado.rede="";montaFiltros();render()});
  redes.forEach(function(r){chip(fr,r,estado.rede===r,function(){estado.rede=r;montaFiltros();render()})});
}
/* Período, rede e busca valem juntos, nas duas listas. */
function filtra(aba){
  var ts=termos(estado.q),lim;
  if(aba==="ag")lim=estado.dias?somaDias(D.hoje,estado.dias-1):"9999";
  else lim=estado.dias?somaDias(D.hoje,-(estado.dias-1)):"0000";
  return LISTAS[aba].filter(function(it){
    var noPeriodo=aba==="ag"?it.d<=lim:it.d>=lim;
    return noPeriodo&&(!estado.rede||it.n.indexOf(estado.rede)>=0)&&(!ts.length||casa(it,ts));
  });
}
var NOME={ag:"Agendados",pub:"Publicados"};
function trocaAba(a){estado.aba=a;if(a==="ag"&&estado.dias>=D.dias)estado.dias=0;if(a==="pub"&&estado.dias>=D.dias)estado.dias=0;history.replaceState(null,"",a==="pub"?"#publicados":location.pathname+location.search);montaFiltros();render()}
function itemHtml(it,aba,idx,ts){
  var tipo=D.kinds[it.k]||it.f,tem=it.m.length>0,ehVideo=tem&&it.m[0].v;
  var selo=it.m.length>1?'<span class="selo">'+it.m.length+(it.k==="carrossel"?" lâminas":" arquivos")+'</span>':"";
  var capa=it.i?'<img loading="lazy" alt="" src="'+esc(it.i)+'">':'<div class="thumb vazia" style="width:100%;height:100%;--tc:'+(COR[it.k]||"var(--cinza)")+'"></div>';
  var acoes="";
  if(tem)acoes+='<span class="ver">'+(ehVideo?"Assistir":it.m.length>1?"Ver lâminas":"Ver arte")+' →</span>';
  if(tem){var dl=it.m.length>1&&it.z?it.z:it.m[0].b;if(dl)acoes+='<a class="dl" href="'+esc(dl)+'" download>'+BAIXA+(it.m.length>1&&it.z?"Baixar tudo":"Baixar")+'</a>'}
  if(aba==="pub"&&it.u){var ks=Object.keys(it.u);ks.forEach(function(r){acoes+='<a class="post" href="'+esc(it.u[r])+'" target="_blank" rel="noopener">'+(ks.length>1?"Ver no "+esc(r):"Ver post")+SETA+'</a>'})}
  return '<article class="item'+(tem?' abre':'')+'"'+(tem?' role="button" tabindex="0" data-i="'+aba+':'+idx+'" aria-label="Ver: '+esc(it.t)+'"':'')+'>'
    +(it.h?'<div class="hora">'+esc(it.h)+'</div>':'<div class="hora sem">'+(aba==="ag"?"Horário a definir":"Sem horário")+'</div>')
    +'<div class="capa">'+capa+(ehVideo?'<span class="play"><span></span></span>':'')+selo+'</div>'
    +'<div class="info"><div class="tit">'+realca(it.t,ts)+'</div>'
    +(it.l?'<div class="leg">'+realca(it.l.replace(/\\s+/g," "),ts,ts.length?180:0)+'</div>':'')
    +'<div class="det"><span class="tipo" style="background:'+(COR[it.k]||"var(--cinza)")+'">'+esc(tipo)+'</span>'
    +it.n.map(function(r){return'<span class="rede">'+realca(r,ts)+'</span>'}).join("")+'</div>'
    +(acoes?'<div class="acoes">'+acoes+'</div>':'')+'</div></article>';
}
function render(){
  var aba=estado.aba,outra=aba==="ag"?"pub":"ag",ts=termos(estado.q);
  var its=filtra(aba),nOutra=filtra(outra).length,el=document.getElementById("lista");
  document.getElementById("n-ag").textContent=aba==="ag"?its.length:nOutra;
  document.getElementById("n-pub").textContent=aba==="pub"?its.length:nOutra;
  ["ag","pub"].forEach(function(a){var b=document.getElementById("aba-"+a);b.setAttribute("aria-selected",a===aba?"true":"false");b.tabIndex=a===aba?0:-1});
  document.getElementById("titulo").textContent=aba==="ag"?"O que vai ao ar nos próximos dias":"O que já foi ao ar";
  document.getElementById("proxima").hidden=aba!=="ag"||!D.itens.length;
  document.getElementById("q-limpar").hidden=!estado.q;
  var cont=document.getElementById("contagem");
  if(ts.length){
    cont.hidden=false;
    cont.innerHTML="Busca por “"+esc(estado.q.trim())+"”: <b>"+plural(aba==="ag"?its.length:nOutra,"agendado","agendados")+"</b> e <b>"+plural(aba==="pub"?its.length:nOutra,"publicado","publicados")+"</b>.";
  }else cont.hidden=true;

  var resumo=document.getElementById("resumo");
  var dias={};its.forEach(function(it){(dias[it.d]=dias[it.d]||[]).push(it)});
  var chaves=Object.keys(dias).sort();if(aba==="pub")chaves.reverse();
  if(aba==="ag")resumo.innerHTML=!D.itens.length?"Nenhuma publicação agendada no momento.":its.length?"<b>"+plural(its.length,"publicação agendada","publicações agendadas")+"</b> em "+plural(chaves.length,"dia","dias")+", de "+esc(curto(chaves[0]))+" a "+esc(curto(chaves[chaves.length-1]))+".":"Nenhuma publicação agendada nesse filtro.";
  else resumo.innerHTML=!D.pub.length?"Nenhuma publicação nos últimos "+D.dias+" dias.":its.length?"<b>"+plural(its.length,"publicação","publicações")+"</b> no ar, de "+esc(curto(chaves[chaves.length-1]))+" a "+esc(curto(chaves[0]))+".":"Nenhuma publicação nesse filtro.";

  var h="";
  if(!its.length){
    if(ts.length){
      h='<div class="vazio"><b>Nada encontrado em '+NOME[aba]+' para “'+esc(estado.q.trim())+'”</b>'
        +(nOutra?'Mas há '+plural(nOutra,"resultado","resultados")+' em '+NOME[outra]+'.<br><button type="button" class="chip" data-ir="'+outra+'">Ver em '+NOME[outra]+'</button>'
        :'A busca olha o título, a legenda e a rede, sem diferenciar acentos. Tente outra palavra ou limpe a busca.<br><button type="button" class="chip" data-limpa="1">Limpar busca</button>')+'</div>';
    }else if(!LISTAS[aba].length){
      h=aba==="ag"?'<div class="vazio"><b>Agenda em aberto</b>Assim que novas publicações forem agendadas no eKyte, elas aparecem aqui com data e horário.</div>'
        :'<div class="vazio"><b>Nada publicado nos últimos '+D.dias+' dias</b>Quando os posts forem ao ar, eles aparecem aqui com o link.</div>';
    }else h='<div class="vazio"><b>Nada neste período</b>Troque o período ou a rede para ver as outras publicações.</div>';
  }
  chaves.forEach(function(d){
    var rel=relativo(d);
    h+='<section class="dia"><div class="dia-cab"><h2>'+esc(nomeDia(d))+'</h2>'+(rel?'<span class="tag">'+rel+'</span>':"")+'<span class="qtd">'+plural(dias[d].length,"publicação","publicações")+'</span></div>';
    dias[d].forEach(function(it){h+=itemHtml(it,aba,LISTAS[aba].indexOf(it),ts)});
    h+="</section>";
  });
  el.innerHTML=h;
}
(function proxima(){
  var p=D.itens[0];if(!p)return;
  var rel=relativo(p.d),el=document.getElementById("proxima");
  el.innerHTML=(p.i?'<img alt="" src="'+esc(p.i)+'">':"")+'<div class="quando"><div class="rot">Próxima publicação</div><div class="data">'+esc(rel?rel+", "+nomeDia(p.d).split(",").slice(1).join(",").trim():nomeDia(p.d))+(p.h?" às "+esc(p.h):"")+'</div><div class="tit">'+esc(p.t)+(p.n.length?" · "+esc(p.n.join(", ")):"")+'</div></div>';
  if(p.m.length){el.style.cursor="pointer";el.setAttribute("role","button");el.tabIndex=0;el.onclick=function(){vAbre("ag:0",el)};el.onkeydown=function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();vAbre("ag:0",el)}}}
})();
var V={it:null,aba:"ag",pos:0,volta:null},visor=document.getElementById("visor");
function vMostra(){
  var it=V.it,m=it.m[V.pos],el=document.getElementById("v-midia");
  el.innerHTML=m.v?'<video controls autoplay playsinline preload="metadata" poster="'+esc(m.i)+'" src="'+esc(m.v)+'"></video>':'<img alt="'+esc(it.t)+'" src="'+esc(m.g||m.i)+'">';
  var mais=it.m.length>1;
  document.getElementById("v-ant").hidden=!mais;document.getElementById("v-prox").hidden=!mais;
  document.getElementById("v-pontos").innerHTML=mais?it.m.map(function(_,i){return'<i class="'+(i===V.pos?"on":"")+'"></i>'}).join(""):"";
  document.getElementById("v-tit").innerHTML=esc(it.t)+'<div class="sub">'+(V.aba==="pub"?"Publicado · ":"")+esc(nomeDia(it.d))+(it.h?" às "+esc(it.h):"")+(it.n.length?" · "+esc(it.n.join(", ")):"")+(mais?" · "+(V.pos+1)+" de "+it.m.length:"")+'</div>';
  document.getElementById("v-leg").textContent=it.l||"";
  var vb=document.getElementById("v-baixar"),vz=document.getElementById("v-zip");
  vb.href=m.b||"#";vb.hidden=!m.b;vb.setAttribute("aria-label",mais?"Baixar o arquivo "+(V.pos+1)+" de "+it.m.length:"Baixar o arquivo");
  vz.href=it.z||"#";vz.hidden=!(mais&&it.z);
  if(mais){var prox=it.m[(V.pos+1)%it.m.length];if(!prox.v){var pre=new Image();pre.src=prox.g||prox.i}}
}
function vAbre(ref,orig){var p=String(ref).split(":");V.aba=p[0];V.it=LISTAS[p[0]][+p[1]];V.pos=0;V.volta=orig;if(!V.it||!V.it.m.length)return;visor.hidden=false;document.body.style.overflow="hidden";vMostra();document.getElementById("v-fechar").focus()}
function vFecha(){visor.hidden=true;document.getElementById("v-midia").innerHTML="";document.body.style.overflow="";if(V.volta)V.volta.focus()}
function vPassa(d){if(!V.it)return;var n=V.it.m.length;V.pos=(V.pos+d+n)%n;vMostra()}
document.getElementById("v-fechar").onclick=vFecha;
document.getElementById("v-ant").onclick=function(){vPassa(-1)};
document.getElementById("v-prox").onclick=function(){vPassa(1)};
visor.addEventListener("click",function(e){if(e.target===visor||e.target.classList.contains("palco")||e.target.id==="v-midia")vFecha()});
document.addEventListener("keydown",function(e){if(visor.hidden)return;if(e.key==="Escape")vFecha();else if(e.key==="ArrowLeft")vPassa(-1);else if(e.key==="ArrowRight")vPassa(1)});
var tx=null;visor.addEventListener("touchstart",function(e){tx=e.touches[0].clientX},{passive:true});
visor.addEventListener("touchend",function(e){if(tx===null)return;var dx=e.changedTouches[0].clientX-tx;tx=null;if(Math.abs(dx)>50)vPassa(dx<0?1:-1)});
var lista=document.getElementById("lista");
lista.addEventListener("click",function(e){
  if(!e.target.closest)return;
  if(e.target.closest("a"))return; /* "Ver post" abre o link, não o visualizador */
  var ir=e.target.closest("[data-ir]");if(ir){trocaAba(ir.getAttribute("data-ir"));return}
  if(e.target.closest("[data-limpa]")){limpaBusca();return}
  var t=e.target.closest("[data-i]");if(t)vAbre(t.getAttribute("data-i"),t)});
lista.addEventListener("keydown",function(e){if(e.key!=="Enter"&&e.key!==" ")return;if(e.target.closest&&e.target.closest("a"))return;var t=e.target.closest&&e.target.closest("[data-i]");if(t&&t===e.target){e.preventDefault();vAbre(t.getAttribute("data-i"),t)}});
document.querySelectorAll(".aba").forEach(function(b){
  b.onclick=function(){trocaAba(b.getAttribute("data-aba"))};
  b.onkeydown=function(e){if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();var a=estado.aba==="ag"?"pub":"ag";trocaAba(a);document.getElementById("aba-"+a).focus()}};
});
var q=document.getElementById("q");
q.addEventListener("input",function(){estado.q=q.value;render()});
q.addEventListener("keydown",function(e){if(e.key==="Escape"&&q.value){e.preventDefault();limpaBusca()}});
function limpaBusca(){q.value="";estado.q="";render();q.focus()}
document.getElementById("q-limpar").onclick=limpaBusca;
window.addEventListener("hashchange",function(){var a=location.hash==="#publicados"?"pub":"ag";if(a!==estado.aba)trocaAba(a)});
montaFiltros();render();
</script>
</body>
</html>`;
}

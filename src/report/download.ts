/**
 * Download dos arquivos originais das publicações (para o cliente baixar da página de publicações).
 *
 *   GET /relatorio/baixar/:id?s=<assinatura>&k=i|v[&n=<nome do arquivo>]
 *   GET /relatorio/baixar-tudo?a=i123,v456&s=<assinatura da lista>[&n=<título>]   (.zip sem compressão)
 *
 * Sempre passa pelo servidor (não redireciona para o armazenamento), para o navegador
 * receber "Content-Disposition: attachment" e salvar o arquivo em vez de abrir.
 */

import type { Express, Request, Response } from "express";
import { companyUrl, getRawClient } from "../services/ekyte-client.js";
import { verify } from "../services/publications.js";
import { MAX_ZIP } from "./agenda.js";

const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "application/pdf": "pdf",
};

/** Nome de arquivo seguro (sem pastas nem caracteres de controle); acrescenta extensão pelo tipo, se faltar. */
export function nomeSeguro(nome: unknown, tipo: string, padrao: string): string {
  let n = String(nome ?? "").replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
  if (!n) n = padrao;
  const ext = EXT[tipo.split(";")[0].trim().toLowerCase()];
  if (ext && !/\.[a-z0-9]{2,5}$/i.test(n)) n += `.${ext}`;
  return n;
}

function disposition(nome: string): string {
  const ascii = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}

async function abrir(id: number): Promise<{ stream: NodeJS.ReadableStream & { destroy: () => void }; type: string; length?: string }> {
  const up = await getRawClient().get(companyUrl(`artifacts/${id}/download`), {
    responseType: "stream",
    validateStatus: (s) => s >= 200 && s < 300,
    timeout: 0,
    maxRedirects: 5,
  });
  return {
    stream: up.data as NodeJS.ReadableStream & { destroy: () => void },
    type: `${up.headers["content-type"] ?? "application/octet-stream"}`,
    length: up.headers["content-length"] ? String(up.headers["content-length"]) : undefined,
  };
}

// ---------------------------------------------------------------- zip (store, em streaming)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(crc: number, buf: Buffer): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d = new Date()): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

interface Entrada { nome: Buffer; crc: number; tam: number; offset: number }

/** Escreve um .zip sem compressão (imagens e vídeos já são comprimidos), arquivo por arquivo. */
export async function escreveZip(
  res: Pick<Response, "write" | "once">,
  arquivos: { id: number; nome: (tipo: string) => string }[],
  fechou: () => boolean,
  abrirArquivo: typeof abrir = abrir
): Promise<void> {
  const { time, date } = dosDateTime();
  const entradas: Entrada[] = [];
  let offset = 0;
  const escreve = (b: Buffer) =>
    new Promise<void>((ok) => {
      offset += b.length;
      if (!res.write(b)) res.once("drain", ok);
      else ok();
    });

  for (const a of arquivos) {
    if (fechou()) return;
    let arq;
    try {
      arq = await abrirArquivo(a.id);
    } catch (e) {
      console.error(`[baixar-tudo] ${a.id}:`, e instanceof Error ? e.message : e);
      continue; // pula o que falhar; o resto vai no .zip
    }
    const nome = Buffer.from(a.nome(arq.type), "utf8");
    const inicio = offset;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0808, 6); // bit 3: tamanhos no descritor; bit 11: nome em UTF-8
    h.writeUInt16LE(0, 8);      // sem compressão
    h.writeUInt16LE(time, 10);
    h.writeUInt16LE(date, 12);
    h.writeUInt16LE(nome.length, 26);
    await escreve(Buffer.concat([h, nome]));
    let crc = 0;
    let tam = 0;
    for await (const parte of arq.stream as AsyncIterable<Buffer>) {
      if (fechou()) {
        arq.stream.destroy();
        return;
      }
      crc = crc32(crc, parte);
      tam += parte.length;
      await escreve(parte);
    }
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc, 4);
    dd.writeUInt32LE(tam, 8);
    dd.writeUInt32LE(tam, 12);
    await escreve(dd);
    entradas.push({ nome, crc, tam, offset: inicio });
  }

  const inicioCentral = offset;
  for (const e of entradas) {
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0808, 8);
    c.writeUInt16LE(0, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(e.crc, 16);
    c.writeUInt32LE(e.tam, 20);
    c.writeUInt32LE(e.tam, 24);
    c.writeUInt16LE(e.nome.length, 28);
    c.writeUInt32LE(e.offset, 42);
    await escreve(Buffer.concat([c, e.nome]));
  }
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(offset - inicioCentral, 12);
  fim.writeUInt32LE(inicioCentral, 16);
  await escreve(fim);
}

// ---------------------------------------------------------------- rotas

export function registerDownloadRoutes(app: Express): void {
  app.get("/relatorio/baixar/:id", async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const k = req.query.k === "v" ? "v" : "i";
    if (!Number.isInteger(id) || id <= 0 || !verify(k, id, req.query.s)) {
      res.status(404).type("text/plain").send("Arquivo não encontrado. Confira o link.");
      return;
    }
    try {
      const arq = await abrir(id);
      res.setHeader("Content-Type", arq.type);
      if (arq.length) res.setHeader("Content-Length", arq.length);
      res.setHeader("Content-Disposition", disposition(nomeSeguro(req.query.n, arq.type, `arquivo-${id}`)));
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      req.on("close", () => arq.stream.destroy());
      arq.stream.pipe(res);
    } catch (e) {
      console.error(`[baixar] ${id}:`, e instanceof Error ? e.message : e);
      if (!res.headersSent) res.status(502).type("text/plain").send("Não consegui buscar o arquivo no eKyte agora. Tente de novo em alguns minutos.");
    }
  });

  app.get("/relatorio/baixar-tudo", async (req: Request, res: Response) => {
    const lista = typeof req.query.a === "string" ? req.query.a : "";
    const itens = lista.split(",").map((x) => /^([iv])(\d+)$/.exec(x)).filter((m): m is RegExpExecArray => !!m);
    if (!itens.length || itens.length > MAX_ZIP || !verify("i", `zip:${lista}`, req.query.s)) {
      res.status(404).type("text/plain").send("Arquivos não encontrados. Confira o link.");
      return;
    }
    const titulo = nomeSeguro(req.query.n, "", "publicacao").replace(/\.[a-z0-9]{2,5}$/i, "");
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", disposition(`${titulo}.zip`));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    let fechou = false;
    req.on("close", () => { fechou = true; });
    const casas = String(itens.length).length < 2 ? 2 : String(itens.length).length;
    try {
      await escreveZip(
        res,
        itens.map((m, i) => ({
          id: Number(m[2]),
          // Ordem do carrossel no nome: "01 - titulo.png", "02 - …"
          nome: (tipo: string) => `${String(i + 1).padStart(casas, "0")} - ${nomeSeguro(titulo, tipo, "arquivo")}`,
        })),
        () => fechou
      );
      res.end();
    } catch (e) {
      console.error("[baixar-tudo]:", e instanceof Error ? e.message : e);
      res.destroy();
    }
  });
}

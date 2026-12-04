/**
 * Publicações (peças) de um workspace — base do relatório de entregas.
 *
 * No Ekyte, cada peça entregue fica cadastrada como uma "publicação"
 * (ctc-task-form) dentro da tarefa: tem formato (Post Único, Carrossel, Reels…),
 * título, imagem de capa, data de veiculação e link do post publicado.
 * O briefing e o campo "quantidade" costumam estar vazios ou com o texto padrão
 * do modelo, então NÃO servem para contar peças.
 */

import { createHmac, createHash } from "node:crypto";
import { apiGet, companyUrl, companyV2Url, getCompanyId, getRawClient } from "./ekyte-client.js";

export type PieceKind = "carrossel" | "estatico" | "video" | "email" | "artigo";

export const KIND_LABEL: Record<PieceKind, string> = {
  carrossel: "Carrossel",
  estatico: "Estático",
  video: "Vídeo",
  email: "E-mail marketing",
  artigo: "Blog / LinkedIn",
};

export interface Piece {
  taskId: number;
  taskTitle: string;
  taskType: string;
  formId: number | null;
  format: string;          // nome do formato no Ekyte (ex.: "Post Carrossel: Feed")
  kind: PieceKind;
  title: string;
  date: string;            // AAAA-MM-DD usada para o mês
  month: string;           // AAAA-MM
  imageId: number | null;  // artefato de capa (imagem)
  videoId: number | null;  // artefato de vídeo (capa gerada a partir de um quadro)
  slides: number;          // imagens no formulário (carrossel)
  approved: boolean;
  published: boolean;
  postUrl: string | null;
  networks: string[];      // Instagram, Facebook, TikTok, LinkedIn…
  status: PieceStatus;
  /** Uma entrada por canal agendado no eKyte (data e hora de veiculação). */
  slots?: Slot[];
  /** Todos os arquivos da publicação (lâminas do carrossel, vídeo, capa), na ordem do formulário. */
  media?: MediaFile[];
  /** Legenda (texto do post), sem HTML. */
  caption?: string;
}

export interface MediaFile {
  id: number;
  video: boolean;
  /** Nome do arquivo no eKyte (para o download). */
  name?: string;
}

/** Arquivos de imagem e vídeo anexados à publicação; a capa entra primeiro se não estiver no formulário. */
export function mediaDaPublicacao(f: Record<string, any>): MediaFile[] {
  const out: MediaFile[] = [];
  const seen = new Set<number>();
  const push = (id: unknown, name: unknown) => {
    if (typeof id !== "number" || seen.has(id)) return;
    const n = `${name ?? ""}`;
    const video = VIDEO_EXT.test(n);
    if (!video && !IMAGE_EXT.test(n)) return;
    seen.add(id);
    out.push({ id, video, name: n || undefined });
  };
  for (const v of Object.values(parseValues(f.values))) {
    if (!Array.isArray(v)) continue;
    for (const a of v) push(a?.id, a?.name);
  }
  if (typeof f.thumbnailId === "number" && !seen.has(f.thumbnailId)) {
    const n = `${f.thumbnail?.name ?? ""}`;
    if (VIDEO_EXT.test(n) || IMAGE_EXT.test(n)) {
      seen.add(f.thumbnailId);
      out.unshift({ id: f.thumbnailId, video: VIDEO_EXT.test(n), name: n || undefined });
    }
  }
  return out;
}

/** Veiculação de uma peça num canal: data/hora no horário de Brasília. */
export interface Slot {
  date: string;            // AAAA-MM-DD
  time: string;            // HH:MM ("" quando o eKyte não traz horário)
  network: string;         // Instagram, Facebook, LinkedIn…
  published: boolean;
  postUrl: string | null;
}

export type PieceStatus = "publicada" | "agendada" | "entregue" | "producao";

export const STATUS_LABEL: Record<PieceStatus, string> = {
  publicada: "Publicada",
  agendada: "Agendada",
  entregue: "Entregue",
  producao: "Em produção",
};

function pieceStatus(published: boolean, date: string, taskSituation: unknown): PieceStatus {
  if (published) return "publicada";
  const today = new Date().toISOString().slice(0, 10);
  if (date && date > today) return "agendada";
  return taskSituation === 30 ? "entregue" : "producao";
}

export interface OtherDelivery {
  taskId: number;
  title: string;
  taskType: string;
  date: string;
  month: string;
}

export interface WorkspaceReport {
  workspaceId: number;
  workspaceName: string;
  generatedAt: string;
  pieces: Piece[];
  others: OtherDelivery[];   // entregas sem peça cadastrada (planejamento, ideias…)
  tasksScanned: number;
}

// ---------------------------------------------------------------- helpers

function day(s: unknown): string | null {
  return typeof s === "string" && s.length >= 10 ? s.slice(0, 10) : null;
}

/**
 * Data e hora de uma data do eKyte no horário de Brasília.
 * Sem fuso no texto ("2026-11-20T10:30:00"), o eKyte já grava no horário local; com "Z" ou offset, converte.
 * Meia-noite em ponto conta como "sem horário" (é o padrão quando só a data foi preenchida).
 */
export function localDateTime(s: unknown): { date: string; time: string } | null {
  if (typeof s !== "string" || s.length < 10) return null;
  let date = s.slice(0, 10);
  let time = s.length >= 16 ? s.slice(11, 16) : "";
  if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", hourCycle: "h23",
        }).formatToParts(d).map((x) => [x.type, x.value])
      );
      date = `${parts.year}-${parts.month}-${parts.day}`;
      time = `${parts.hour}:${parts.minute}`;
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (!/^\d{2}:\d{2}$/.test(time) || time === "00:00") time = "";
  return { date, time };
}

function clean(s: unknown, max = 140): string {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

/** Texto da legenda: campo descrição da publicação, sem HTML, com quebras de linha preservadas. */
export function legenda(s: unknown, max = 1200): string {
  const t = String(s ?? "")
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

function parseValues(v: unknown): Record<string, any> {
  if (!v || typeof v !== "string") return {};
  try {
    const o = JSON.parse(v);
    return (o && typeof o.form === "object" && o.form) || {};
  } catch {
    return {};
  }
}

/** Hassif & Delfino: regras de contagem só deste workspace (ver ajustarPecasHassif). */
const HASSIF_DELFINO = new Set<number>([113924]);

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Hassif & Delfino:
 * - publicação não publicada repetida (mesmo título de uma publicada na mesma tarefa) sai;
 * - não publicada em tarefa ativa/pausada conta no mês do prazo da tarefa;
 * - não publicada em tarefa concluída com data mais de 45 dias antes da conclusão
 *   (data de veiculação que ficou no padrão) conta no mês da conclusão.
 */
export function ajustarPecasHassif(pieces: Piece[], task: Record<string, any>): Piece[] {
  const chave = (t: string) => t.replace(/\.{3}|…/g, "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 40);
  const publicadas = new Set(pieces.filter((p) => p.published).map((p) => chave(p.title)));
  // A listagem de tarefas não traz resolvedDate; sem ele, vale o prazo da tarefa.
  const resolvida = day(task.resolvedDate) ?? day(task.currentDueDate);
  const prazo = day(task.currentDueDate);
  return pieces
    .filter((p) => p.published || !publicadas.has(chave(p.title)))
    .map((p) => {
      if (p.published) return p;
      let date = p.date;
      if (task.situation === 30) {
        if (resolvida && date && Date.parse(resolvida) - Date.parse(date) > 45 * DIA_MS) date = resolvida;
      } else if (prazo) {
        date = prazo;
      }
      if (date === p.date) return p;
      return { ...p, date, month: date.slice(0, 7), status: pieceStatus(false, date, task.situation) };
    });
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|avi)$/i;

/** Publicações que são etapa de produção (roteiro, pauta), não peça entregue. */
export function isWorkingForm(f: Record<string, any>, workspaceId = 0): boolean {
  const name = `${f.form?.name ?? ""}`.toLowerCase();
  if (/roteiro|pauta|briefing|copy only/.test(name)) return true;
  if (HASSIF_DELFINO.has(workspaceId)) {
    // Hassif & Delfino: texto do site não é peça; roteiro cadastrado no formato de Reel também não.
    if (/copy de site/.test(name)) return true;
    if (/^\s*roteiro\b/i.test(`${f.formName ?? ""}`)) return true;
  }
  return false;
}

/** Classifica uma publicação do Ekyte. */
/** Workspaces em que o formato "Linkedln" (texto, sem imagem) conta como Blog/LinkedIn. Talst. */
/** Hassif & Delfino também: os "Linkedln" de lá são artigos (texto longo) da tarefa "Blog e LinkedIn". */
const LINKEDLN_COMO_ARTIGO = new Set<number>([113926, 113924]);

export function classifyForm(f: Record<string, any>, taskType: string, taskTitle = "", workspaceId = 0): PieceKind {
  const name = `${f.form?.name ?? ""}`.toLowerCase();
  const channels: any[] = Array.isArray(f.ctcTaskFormChannel) ? f.ctcTaskFormChannel : [];
  const thumb = `${f.thumbnail?.name ?? ""}`;
  const hasVideoFile = VIDEO_EXT.test(thumb) || channels.some((c) => c?.isVideo === 1);

  if (/e-?mail/.test(name)) return "email";
  if (/carross/.test(name) || f.form?.formType === 50) return "carrossel";
  if (hasVideoFile) return "video";
  // Thumbnail de YouTube ("Tamb TalstCast…") cadastrada no formato "Post Vídeo: YouTube":
  // sem arquivo de vídeo, a peça entregue é a arte da capa, não o vídeo.
  if (/youtube/.test(name) && /\b(tamb|thumb|thumbnail|miniatura)\b/i.test(taskTitle)) return "estatico";
  // "Post Único: Story, Reel, Short, TikTok" serve para story em imagem E para vídeo:
  // sem arquivo de vídeo, é estático; sem nenhuma capa, vale o nome do formato.
  if (/v[ií]deo|video|youtube/.test(name)) return "video";
  // Capa de vídeo feita pela equipe é arte, não vídeo (ex.: "Capa video Augusto Tik Tok").
  if (/^\s*capa\b/i.test(`${f.formName ?? ""}`)) return "estatico";
  if (/reel|tiktok|short/.test(name) && !f.thumbnailId) return "video";
  if (/blog|artigo|linkedin/.test(name) && !f.thumbnailId) return "artigo";
  // "Linkedln" (grafia do eKyte): só vira artigo nos workspaces listados; Bagueira e Augusto seguem como estático.
  if (/linkedln/.test(name) && !f.thumbnailId && LINKEDLN_COMO_ARTIGO.has(workspaceId)) return "artigo";
  if (/e-?mail/i.test(taskType)) return "email";
  return "estatico";
}

/** Para tarefas sem publicação cadastrada: decide se vira peça ou "outra entrega". */
function classifyTaskWithoutForms(title: string, type: string): PieceKind | null {
  const t = `${title} ${type}`.toLowerCase();
  if (/e-?mail/.test(t)) return "email";
  if (/blog|linkedln|linkedin|artigo/.test(t)) return "artigo";
  if (/planejamento|estrat[eé]gia|ideia|ticket|an[aá]lise|ap\. ?(comercial|institucional)/.test(t)) return null;
  if (/editorial m[eê]s|roteiro/.test(t)) return null; // editorial sem peças cadastradas = roteiros
  if (/v[ií]deo|podcast|reels/.test(t)) return "video";
  if (/m[ií]dia off|arte|story|storie|post|comunicado|informativo|cart[aã]o|etiqueta|quadro|tag|chap[eé]u/.test(t)) return "estatico";
  return null;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

// ---------------------------------------------------------------- data

export async function fetchTaskForms(taskId: number): Promise<Record<string, any>[]> {
  const data = await apiGet<unknown>(companyV2Url(`ctc-tasks/${taskId}/forms`));
  return Array.isArray(data) ? (data as Record<string, any>[]) : [];
}

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

/** Primeira imagem anexada nos campos do formulário (capa enviada junto com o vídeo). */
function capaNoFormulario(f: Record<string, any>): number | null {
  for (const v of Object.values(parseValues(f.values))) {
    if (!Array.isArray(v)) continue;
    for (const a of v) if (typeof a?.id === "number" && IMAGE_EXT.test(`${a?.name ?? ""}`)) return a.id;
  }
  return null;
}

export function formToPiece(f: Record<string, any>, task: Record<string, any>): Piece {
  const taskType = `${task.ctcTaskType?.name ?? task.task_type ?? ""}`;
  const channels: any[] = Array.isArray(f.ctcTaskFormChannel) ? f.ctcTaskFormChannel : [];
  const pubDates = channels.map((c) => day(c?.publicationDateStart)).filter(Boolean) as string[];
  const postUrl = channels.find((c) => typeof c?.postUrl === "string" && c.postUrl)?.postUrl ?? null;
  const values = parseValues(f.values);
  const images = Array.isArray(values["2"]) ? values["2"] : [];
  const tags: any[] = Array.isArray(f.tags) ? f.tags : [];
  const published = Boolean(postUrl) || channels.some((c) => c?.status === 3);
  const networks = [
    ...new Set(
      [
        ...channels.map((c) => c?.channel?.media?.name),
        ...(Array.isArray(f.selectedFormMedias) ? f.selectedFormMedias.map((m: any) => m?.name) : []),
      ].filter((n): n is string => typeof n === "string" && n.length > 0)
    ),
  ];
  const date =
    pubDates.sort()[0] ??
    day(f.placementStartDate) ??
    day(task.resolvedDate) ??
    day(task.currentDueDate) ??
    "";
  return {
    taskId: task.id,
    taskTitle: clean(task.title, 120),
    taskType,
    formId: f.id ?? null,
    format: `${f.form?.name ?? ""}`,
    kind: classifyForm(f, taskType, `${task.title ?? ""}`, Number(task.workspace?.id ?? task.workspaceId ?? 0)),
    title: clean(f.formName || f.description || task.title),
    date,
    month: date.slice(0, 7),
    imageId:
      typeof f.thumbnailId === "number" && !VIDEO_EXT.test(`${f.thumbnail?.name ?? ""}`)
        ? f.thumbnailId
        : // Hassif & Delfino: vídeo com capa em imagem no formulário mostra essa capa no card.
          HASSIF_DELFINO.has(Number(task.workspace?.id ?? task.workspaceId ?? 0)) && VIDEO_EXT.test(`${f.thumbnail?.name ?? ""}`)
          ? capaNoFormulario(f)
          : null,
    videoId: typeof f.thumbnailId === "number" && VIDEO_EXT.test(`${f.thumbnail?.name ?? ""}`) ? f.thumbnailId : null,
    slides: images.length,
    approved: tags.some((t) => /aprovad/i.test(`${t?.name ?? ""}`)),
    published,
    postUrl,
    networks,
    status: pieceStatus(published, date, task.situation),
    media: mediaDaPublicacao(f),
    caption: legenda(f.description) || undefined,
    slots: channels
      .map((c): Slot | null => {
        const url = typeof c?.postUrl === "string" && c.postUrl ? c.postUrl : null;
        const pub = Boolean(url) || c?.status === 3;
        // Canal publicado sem data de veiculação: vale a data em que o eKyte registrou a publicação.
        const dt = localDateTime(c?.publicationDateStart) ?? (pub ? localDateTime(c?.updatedIn) : null);
        if (!dt) return null;
        return {
          ...dt,
          network: `${c?.channel?.media?.name ?? c?.channel?.name ?? ""}`,
          published: pub,
          postUrl: url,
        };
      })
      .filter((x): x is Slot => x !== null),
  };
}

/** Monta o relatório de um workspace: tarefas concluídas, ativas e pausadas (canceladas ficam de fora). */
export async function buildWorkspaceReport(workspaceId: number): Promise<WorkspaceReport> {
  const bySituation = await Promise.all(
    [30, 10, 20].map(async (situation) => {
      const data = await apiGet<Record<string, any>[]>(companyV2Url("ctc-tasks"), {
        limit: 2000,
        workspaceId,
        situation,
      });
      return (Array.isArray(data) ? data : []).map((t): Record<string, any> => ({ ...t, situation }));
    })
  );
  const seen = new Set<number>();
  const list = bySituation.flat().filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));

  const pieces: Piece[] = [];
  const others: OtherDelivery[] = [];
  let workspaceName = "";

  await mapLimit(list, 4, async (task) => {
    workspaceName ||= task.workspace?.name ?? "";
    let forms: Record<string, any>[] = [];
    try {
      forms = await fetchTaskForms(task.id);
    } catch (e) {
      console.error(`[report] forms ${task.id}:`, e instanceof Error ? e.message : e);
    }
    const type = `${task.ctcTaskType?.name ?? ""}`;
    const date = (task.situation === 30 ? day(task.resolvedDate) : null) ?? day(task.currentDueDate) ?? day(task.resolvedDate) ?? "";
    const deliverable = forms.filter((f) => !isWorkingForm(f, workspaceId));
    if (deliverable.length) {
      let taskPieces = deliverable.map((f) => formToPiece(f, task));
      if (HASSIF_DELFINO.has(workspaceId)) taskPieces = ajustarPecasHassif(taskPieces, task);
      pieces.push(...taskPieces);
      return;
    }
    if (forms.length) {
      // só roteiros/pautas cadastrados: entrega de conteúdo sem peça final
      if (task.situation === 30) others.push({ taskId: task.id, title: clean(task.title, 120), taskType: type, date, month: date.slice(0, 7) });
      return;
    }
    const kind = classifyTaskWithoutForms(`${task.title ?? ""}`, type);
    if (kind) {
      pieces.push({
        taskId: task.id,
        taskTitle: clean(task.title, 120),
        taskType: type,
        formId: null,
        format: type,
        kind,
        title: clean(task.title),
        date,
        month: date.slice(0, 7),
        imageId: null,
        videoId: null,
        slides: 0,
        approved: false,
        published: false,
        postUrl: null,
        networks: [],
        status: pieceStatus(false, date, task.situation),
      });
    } else if (task.situation === 30) {
      others.push({ taskId: task.id, title: clean(task.title, 120), taskType: type, date, month: date.slice(0, 7) });
    }
  });

  pieces.sort((a, b) => b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind));
  others.sort((a, b) => b.date.localeCompare(a.date));

  return {
    workspaceId,
    workspaceName,
    generatedAt: new Date().toISOString(),
    pieces,
    others,
    tasksScanned: list.length,
  };
}

// ---------------------------------------------------------------- cache

const CACHE_MS = 6 * 60 * 60 * 1000;
const cache = new Map<number, { at: number; data: Promise<WorkspaceReport> }>();

export function getWorkspaceReport(workspaceId: number, refresh = false, maxAgeMs = CACHE_MS): Promise<WorkspaceReport> {
  const hit = cache.get(workspaceId);
  if (!refresh && hit && Date.now() - hit.at < maxAgeMs) return hit.data;
  const data = buildWorkspaceReport(workspaceId);
  cache.set(workspaceId, { at: Date.now(), data });
  data.catch(() => cache.delete(workspaceId));
  return data;
}

// ---------------------------------------------------------------- links assinados

function secret(): string {
  return (
    process.env.REPORT_SECRET ||
    createHash("sha256").update(`report:${process.env.EKYTE_BEARER_TOKEN ?? ""}:${getCompanyId()}`).digest("hex")
  );
}

export function sign(kind: "r" | "i" | "v", id: number | string): string {
  return createHmac("sha256", secret()).update(`${kind}:${id}`).digest("hex").slice(0, 24);
}

export function verify(kind: "r" | "i" | "v", id: number | string, sig: unknown): boolean {
  return typeof sig === "string" && sig.length === 24 && sign(kind, id) === sig;
}

// ---------------------------------------------------------------- imagens

export async function downloadArtifact(artifactId: number): Promise<{ buf: Buffer; type: string }> {
  const res = await getRawClient().get<ArrayBuffer>(companyUrl(`artifacts/${artifactId}/download`), {
    responseType: "arraybuffer",
  });
  return {
    buf: Buffer.from(res.data),
    type: `${res.headers["content-type"] ?? "application/octet-stream"}`,
  };
}

/**
 * Endereço de onde o ffmpeg pode ler o vídeo.
 * Se o eKyte redireciona para um link temporário (S3), usa esse link sem cabeçalhos;
 * senão, lê do próprio eKyte com o token.
 */
export async function videoSource(artifactId: number): Promise<{ url: string; headers: string }> {
  const path = companyUrl(`artifacts/${artifactId}/download`);
  const client = getRawClient();
  const res = await client.get(path, {
    maxRedirects: 0,
    responseType: "stream",
    validateStatus: (s) => s >= 200 && s < 400,
  });
  const loc = res.headers["location"];
  (res.data as NodeJS.ReadableStream & { destroy?: () => void })?.destroy?.();
  if (res.status >= 300 && typeof loc === "string" && loc) {
    return { url: loc, headers: "" };
  }
  const base = `${client.defaults.baseURL ?? ""}`.replace(/\/+$/, "");
  const auth = `${client.defaults.headers?.["Authorization"] ?? (client.defaults.headers as any)?.common?.Authorization ?? ""}`;
  return {
    url: base + path,
    headers: `Authorization: ${auth}\r\nOrigin: https://app.ekyte.com\r\nReferer: https://app.ekyte.com/\r\n`,
  };
}

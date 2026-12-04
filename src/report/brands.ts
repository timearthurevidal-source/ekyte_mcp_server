/**
 * Marca de cada cliente no relatório de entregas (/relatorio/<workspaceId>).
 *
 * Para adicionar um cliente: copie um bloco de BRANDS, troque o ID do workspace
 * do eKyte e preencha logos, cores, fonte e frases. Workspace sem bloco aqui
 * usa o visual neutro (NEUTRA), com o nome do workspace no lugar da logo.
 */

export interface BrandColors {
  marca: string;        // cor principal (botões, destaques, card de total)
  marcaEscura: string;  // rodapé
  marcaClara: string;   // fundos suaves (topo, miniaturas sem imagem)
  marcaLinha: string;   // linhas sobre o tom de marca
  tinta: string;        // texto
  cinza: string;        // texto secundário
  linha: string;        // bordas
  fundo: string;        // fundo da página
  filtrosFundo: string; // barra de filtros (fundo com leve transparência)
  totalLegenda: string; // legenda dentro do card de total
  rodapeTexto: string;  // texto do rodapé
  // cores por formato e por situação
  carrossel: string;
  estatico: string;
  video: string;
  email: string;
  artigo: string;
  publicada: string;
  agendada: string;
  entregue: string;
  producao: string;
}

export interface Brand {
  /** Nome curto usado no título ("Tudo o que criamos para a Bagueira"). */
  nomeCurto: string;
  /** Nome completo (texto alternativo das logos e linha "Arthur & Vidal para …"). */
  nomeCompleto: string;
  /** Título da página. */
  titulo: string;
  /** Frase de assinatura no rodapé. */
  assinatura: string;
  /** Logo para fundo claro (barra do topo). Sem logo, aparece o nome. */
  logoClara?: string;
  /** Logo para fundo escuro (rodapé). Sem logo, aparece o nome. */
  logoEscura?: string;
  /** Altura das logos em px (padrão: 36 no topo, 32 no rodapé). Útil para logo quadrada. */
  logoAltura?: { topo: number; rodape: number };
  /** Filtro CSS na logo do topo (ex.: escurecer uma logo clara para usar no fundo claro). */
  logoTopoFiltro?: string;
  /** Ícone Material Symbols ao lado de "Arthur & Vidal para …". */
  icone: string;
  /** Nome da fonte (família CSS) e link do Google Fonts. */
  fonte: string;
  fonteUrl?: string;
  cores: BrandColors;
}

import { AUGUSTO_LOGO_ESCURA_PARA_FUNDO_CLARO, AUGUSTO_LOGO_GELO_PARA_FUNDO_ESCURO } from "./logos-augusto.js";
import { TALST_LOGO_BRANCA, TALST_LOGO_PRETA } from "./logos-talst.js";
import { LUCIANO_LOGO_PARA_FUNDO_CLARO, LUCIANO_LOGO_PARA_FUNDO_ESCURO } from "./logos-luciano.js";

const HEEBO = "https://fonts.googleapis.com/css2?family=Heebo:wght@300;400;500;600;700;800&display=swap";

const BAGUEIRA: Brand = {
  nomeCurto: "a Bagueira",
  nomeCompleto: "Bagueira Seguros",
  titulo: "Tudo o que criamos para a Bagueira",
  assinatura: "Proteção e estratégia para o seu patrimônio financeiro.",
  logoClara: "https://bagueiraseguros.com.br/05bagueira_horizontal_preto.webp?v=20260622-8",
  logoEscura: "https://bagueiraseguros.com.br/03bagueira_horizontal_branco.webp?v=20260622-8",
  icone: "verified_user",
  fonte: "Heebo",
  fonteUrl: HEEBO,
  cores: {
    marca: "#0f6b45", marcaEscura: "#0a3d29", marcaClara: "#e7f2ec", marcaLinha: "#c9e0d3",
    tinta: "#16201b", cinza: "#5d6a63", linha: "#dfe6e2", fundo: "#f5f7f6",
    filtrosFundo: "rgba(245,247,246,.96)", totalLegenda: "#d5eadf", rodapeTexto: "#d8e6de",
    carrossel: "#0f6b45", estatico: "#5aa37f", video: "#c9a227", email: "#2f5d8a", artigo: "#8a6f9e",
    publicada: "#0f6b45", agendada: "#2f5d8a", entregue: "#8fb7a1", producao: "#c9a227",
  },
};

/** Visual para workspaces sem marca configurada: grafite neutro, Heebo, nome em texto. */
const NEUTRA_CORES: BrandColors = {
  marca: "#2f3a45", marcaEscura: "#1c232b", marcaClara: "#eef1f4", marcaLinha: "#d5dbe1",
  tinta: "#1b2127", cinza: "#5f6b76", linha: "#e1e5ea", fundo: "#f6f7f9",
  filtrosFundo: "rgba(246,247,249,.96)", totalLegenda: "#d3dae1", rodapeTexto: "#c9d1d9",
  carrossel: "#2f3a45", estatico: "#7d93a8", video: "#c9a227", email: "#2f5d8a", artigo: "#8a6f9e",
  publicada: "#2f3a45", agendada: "#2f5d8a", entregue: "#9aa8b5", producao: "#c9a227",
};

const AUGUSTO_ESTEVES: Brand = {
  nomeCurto: "o Augusto",
  nomeCompleto: "Augusto Esteves Jr.",
  titulo: "Tudo o que criamos para o Augusto",
  assinatura: "Clareza de cenário, estratégia e decisão bem feita.",
  // logos oficiais (Drive do cliente): verde escuro no topo, gelo no rodapé
  logoClara: AUGUSTO_LOGO_ESCURA_PARA_FUNDO_CLARO,
  logoEscura: AUGUSTO_LOGO_GELO_PARA_FUNDO_ESCURO,
  logoAltura: { topo: 54, rodape: 64 },
  icone: "apartment",
  fonte: "Heebo",
  fonteUrl: HEEBO,
  // Paleta das logos oficiais: verde escuro #3d6868, verde claro #729191, chumbo #4d4d4d, gelo #f5f5f5.
  // Os demais tons são variações mais claras/escuras dessas cores.
  cores: {
    marca: "#3d6868", marcaEscura: "#2e5050", marcaClara: "#e8eeee", marcaLinha: "#c6d4d4",
    tinta: "#1f2b2b", cinza: "#4d4d4d", linha: "#dce3e3", fundo: "#f5f5f5",
    filtrosFundo: "rgba(245,245,245,.96)", totalLegenda: "#d3e0e0", rodapeTexto: "#d3e0e0",
    carrossel: "#729191", estatico: "#a8bcbc", video: "#3d6868", email: "#9a9a9a", artigo: "#4d4d4d",
    publicada: "#3d6868", agendada: "#4d4d4d", entregue: "#8fabab", producao: "#b5b5b5",
  },
};

const TALST: Brand = {
  nomeCurto: "a Talst",
  nomeCompleto: "Talst Contabilidade",
  titulo: "Tudo o que criamos para a Talst",
  assinatura: "Contabilidade, estratégia e gestão para o seu negócio.",
  // Logo da nova ID: preta no topo, branca no rodapé grafite.
  logoClara: TALST_LOGO_PRETA,
  logoEscura: TALST_LOGO_BRANCA,
  logoAltura: { topo: 34, rodape: 38 },
  icone: "account_balance",
  fonte: "Heebo",
  fonteUrl: HEEBO,
  // Paleta do Manual de Marca: ouro #CD9C42, grafite #111315, cinza #A7ADB5, branco.
  // Grafite como cor principal (o ouro com texto branco fica sem contraste); o ouro é o destaque.
  cores: {
    marca: "#111315", marcaEscura: "#111315", marcaClara: "#f7f0e2", marcaLinha: "#ead8b4",
    tinta: "#111315", cinza: "#5b6067", linha: "#e3e5e8", fundo: "#f7f7f5",
    filtrosFundo: "rgba(247,247,245,.96)", totalLegenda: "#e3c88f", rodapeTexto: "#a7adb5",
    carrossel: "#cd9c42", estatico: "#2b2f34", video: "#8c6a28", email: "#a7adb5", artigo: "#6b7179",
    publicada: "#111315", agendada: "#cd9c42", entregue: "#a7adb5", producao: "#e3c88f",
  },
};

const HASSIF_DELFINO: Brand = {
  nomeCurto: "a Hassif & Delfino",
  nomeCompleto: "Hassif & Delfino Estratégias Patrimoniais",
  titulo: "Tudo o que criamos para a Hassif & Delfino",
  assinatura: "Seu patrimônio merece uma estratégia.",
  // Logo do próprio site (versão clara). No topo, fundo claro, ela é escurecida por filtro.
  logoClara: "https://hassifedelfino.com.br/assets/logo-claro.png",
  logoEscura: "https://hassifedelfino.com.br/assets/logo-claro.png",
  logoTopoFiltro: "brightness(0) saturate(100%)",
  logoAltura: { topo: 40, rodape: 40 },
  icone: "account_balance",
  fonte: "Heebo",
  fonteUrl: HEEBO,
  // Cor do site (theme-color): verde-petróleo #02292F. Demais tons são variações dela.
  cores: {
    marca: "#02292f", marcaEscura: "#011a1e", marcaClara: "#e6eeef", marcaLinha: "#c3d4d6",
    tinta: "#0f1c1e", cinza: "#55666a", linha: "#dde5e6", fundo: "#f5f7f7",
    filtrosFundo: "rgba(245,247,247,.96)", totalLegenda: "#c3d4d6", rodapeTexto: "#c3d4d6",
    carrossel: "#02292f", estatico: "#5e8a90", video: "#2c6670", email: "#9ab0b3", artigo: "#55666a",
    publicada: "#02292f", agendada: "#2c6670", entregue: "#8fadb1", producao: "#c3d4d6",
  },
};

const LUCIANO_DIEHL: Brand = {
  nomeCurto: "o Luciano",
  nomeCompleto: "Luciano Diehl",
  titulo: "Tudo o que criamos para o Luciano",
  assinatura: "Conhecimento que interpreta. Liderança que direciona.",
  // Assinatura "LD." do BrandBook: grafite com detalhes em sálvia no topo, branca no rodapé.
  logoClara: LUCIANO_LOGO_PARA_FUNDO_CLARO,
  logoEscura: LUCIANO_LOGO_PARA_FUNDO_ESCURO,
  logoAltura: { topo: 50, rodape: 58 },
  icone: "insights",
  // BrandBook: Raleway (títulos) + Dubai (apoio). A Dubai não está no Google Fonts; a página usa Raleway.
  fonte: "Raleway",
  fonteUrl: "https://fonts.googleapis.com/css2?family=Raleway:wght@400;500;600;700;800&display=swap",
  // Colorimetria do BrandBook: petróleo #02292F, sálvia #667665, grafite #262726, branco.
  // Os demais tons são variações claras e escuras dessas cores.
  cores: {
    marca: "#02292f", marcaEscura: "#02292f", marcaClara: "#edf0ed", marcaLinha: "#d2dad2",
    tinta: "#262726", cinza: "#55604f", linha: "#e1e5e1", fundo: "#f6f7f6",
    filtrosFundo: "rgba(246,247,246,.96)", totalLegenda: "#c7d2c7", rodapeTexto: "#c3cfc9",
    carrossel: "#02292f", estatico: "#667665", video: "#262726", email: "#8c988c", artigo: "#4a5649",
    publicada: "#02292f", agendada: "#667665", entregue: "#a3afa3", producao: "#c7d2c7",
  },
};

export const BRANDS: Record<number, Brand> = {
  148092: LUCIANO_DIEHL,
  113924: HASSIF_DELFINO,
  113920: BAGUEIRA,
  113919: AUGUSTO_ESTEVES,
  113926: TALST,
};

export function brandFor(workspaceId: number, workspaceName: string): Brand {
  const b = BRANDS[workspaceId];
  if (b) return b;
  const nome = (workspaceName || "o cliente").trim();
  return {
    nomeCurto: nome,
    nomeCompleto: nome,
    titulo: `Tudo o que criamos para ${nome}`,
    assinatura: "Relatório de entregas de marketing.",
    icone: "verified_user",
    fonte: "Heebo",
    fonteUrl: HEEBO,
    cores: NEUTRA_CORES,
  };
}

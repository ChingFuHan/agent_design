export interface DirectionBrief {
  id: string;
  name: string;
  traits: Record<string, string>;
  brief: string;
}

export const CV_BRIEFS: DirectionBrief[] = [
  {
    id: 'd1',
    name: 'Classic Column',
    traits: { layout: 'single column', density: 'high', typography: 'serif headings, traditional', style: 'conservative, ATS-friendly' },
    brief:
      'A traditional single-column layout: header with name and contact line, then stacked sections (summary, experience, education, skills) separated by thin rules. Serif headings (Georgia / Times New Roman stack) with a restrained dark ink palette. High information density with tight-but-readable line spacing. This direction must feel safe for conservative industries and parse well for ATS.',
  },
  {
    id: 'd2',
    name: 'Modern Sidebar',
    traits: { layout: 'two-column with left sidebar', density: 'medium', typography: 'humanist sans-serif', style: 'contemporary, organized' },
    brief:
      'A two-column layout: a left sidebar (about 30% width, subtly tinted background) holding contact, skills and education; the right column holds summary, experience and projects with clear entry headers and bullet lists. Sans-serif type (Segoe UI / system-ui stack), medium density, generous section spacing. This direction must feel contemporary and well-organized.',
  },
  {
    id: 'd3',
    name: 'Editorial Focus',
    traits: { layout: 'asymmetric single column, oversized header', density: 'low', typography: 'large display type, generous whitespace', style: 'bold, editorial' },
    brief:
      'An editorial direction: an oversized typographic header (large name, strong role statement), then a single airy column with strong section hierarchy, thin separators and generous whitespace. Lower density: fewer borders, more breathing room, one restrained accent color used sparingly. This direction must feel confident and design-forward.',
  },
];

export const COVER_LETTER_BRIEFS: DirectionBrief[] = [
  {
    id: 'd1',
    name: 'Executive Letterhead',
    traits: { layout: 'formal top letterhead, centered header', density: 'medium', typography: 'refined serif body, small-caps meta', style: 'formal, executive' },
    brief:
      'A distinguished formal letterhead: prominent top sender block with centered name and contact rule, followed by recipient address, date, subject line, opening salutation, structured argument paragraphs with subtle first-line indents or paragraph spacing, and a clean formal sign-off. Best for formal corporate, legal, or executive roles.',
  },
  {
    id: 'd2',
    name: 'Modern Accent',
    traits: { layout: 'left accent bar, structured callouts', density: 'medium', typography: 'clean geometric sans-serif', style: 'impactful, modern' },
    brief:
      'A modern two-tone layout: a subtle left brand margin or colored accent top banner, clear recipient metadata block, concise opening statement, bulleted core value/accomplishment highlights in a tinted callout box, and an enthusiastic closing. Best for tech, startup, and high-impact commercial roles.',
  },
  {
    id: 'd3',
    name: 'Minimalist Monograph',
    traits: { layout: 'airy single-column, asymmetric margins', density: 'low', typography: 'display sans title, humanist body', style: 'minimalist, creative' },
    brief:
      'A minimalist typographic direction: generous whitespace with asymmetric left margin, refined muted typography, conversational and fluid paragraph flow, subtle sign-off with clear typography hierarchy. Best for creative, product, design, or consulting applications.',
  },
];

export const PORTFOLIO_BRIEFS: DirectionBrief[] = [
  {
    id: 'd1',
    name: 'Grid Showcase',
    traits: { layout: '2-column card grid', density: 'high', typography: 'modern tech sans-serif', style: 'structured, metric-driven' },
    brief:
      'A dynamic grid one-pager: compact hero section with name, title, and key impact statement, followed by a 2-column grid of featured project cards (each with role, problem, tech stack badges, and quantitative outcome), ending with a skills & tools ribbon and contact footer.',
  },
  {
    id: 'd2',
    name: 'Featured Spotlight',
    traits: { layout: 'hero feature + secondary project list', density: 'medium', typography: 'bold display typography', style: 'story-driven, flagship' },
    brief:
      'A flagship showcase layout: large top hero card spotlighting the single most impressive case study with in-depth problem/solution/impact breakdown, followed by a clean secondary list of 2-3 supporting projects and technical capabilities bar.',
  },
  {
    id: 'd3',
    name: 'Timeline Milestones',
    traits: { layout: 'vertical timeline with highlight cards', density: 'medium', typography: 'editorial sans-serif with monospace accents', style: 'chronological, portfolio-journey' },
    brief:
      'A chronological milestone layout: vertical timeline connecting key career and project achievements, highlighting tech stack, links, metrics, and architecture decisions along the journey, framed with elegant borders and subtle badge styling.',
  },
];

export const CV_AUTOBIOGRAPHY_BRIEFS: DirectionBrief[] = [
  {
    id: 'd1',
    name: 'Dual-Page Executive',
    traits: { layout: '2-page package (p1: structured single-column CV, p2: thematic card autobiography)', density: 'medium-high', typography: 'refined tech sans-serif, clean borders', style: 'executive, comprehensive' },
    brief:
      'A comprehensive 2-page package: Page 1 is a clean, single-column quantifiable CV with clear hierarchy (summary, core skills matrix, STAR work experience, education, certs). Page 2 is a structured professional autobiography divided into themed cards with tags (background, core technical deep dive, data/systems, problem-solving methodology, and career vision). Exactly 2 A4 pages with page-break-after on page 1.',
  },
  {
    id: 'd2',
    name: 'Modern Full-Stack Story',
    traits: { layout: '2-page package (p1: 2-column sidebar CV, p2: narrative callout autobiography)', density: 'medium', typography: 'humanist sans-serif with subtle accent badges', style: 'contemporary, storytelling' },
    brief:
      'A modern 2-page narrative package: Page 1 features a modern two-column CV with a tinted left sidebar for skills and meta, and a main column for accomplishments. Page 2 provides an engaging, deep narrative autobiography with highlighted pull-quotes, engineering philosophy boxes, and future impact focus. Exactly 2 A4 pages.',
  },
  {
    id: 'd3',
    name: 'Editorial Engineering Journey',
    traits: { layout: '2-page package (p1: editorial CV, p2: chronological journey & technical statement)', density: 'medium', typography: 'editorial typography with generous margins', style: 'authoritative, journey-driven' },
    brief:
      'An editorial 2-page deep-dive: Page 1 presents a bold, confident typography-led resume. Page 2 presents an in-depth technical journey tracing major engineering milestones, architecture decisions, and troubleshooting philosophies. Exactly 2 A4 pages.',
  },
];

export const DIRECTION_BRIEFS: DirectionBrief[] = CV_BRIEFS;

export function getDirectionBriefs(artifactType: string): DirectionBrief[] {
  const norm = artifactType.toLowerCase().replace(/[_\s]+/g, '-');
  if (norm.includes('autobiography') || norm.includes('bio') || norm.includes('cv-auto')) return CV_AUTOBIOGRAPHY_BRIEFS;
  if (norm.includes('cover') || norm.includes('letter')) return COVER_LETTER_BRIEFS;
  if (norm.includes('portfolio') || norm.includes('project') || norm.includes('one-pager')) return PORTFOLIO_BRIEFS;
  return CV_BRIEFS;
}

export interface DirectionBrief {
  id: string;
  name: string;
  traits: Record<string, string>;
  brief: string;
}

export const DIRECTION_BRIEFS: DirectionBrief[] = [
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

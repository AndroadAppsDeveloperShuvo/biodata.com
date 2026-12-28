// Tool search + category inference for the services/tools section.
// Shared by the React app (HighlightsServices) and the generated client
// site template (clientTemplates embeds TOOL_CATEGORY_KEYWORDS as JSON and
// mirrors inferToolCategory/toolMatchesQuery in inline JS).

export interface ToolLike {
  title?: string;
  subtitle?: string;
}

export const ALL_TOOLS_CATEGORY = 'সব';
export const OTHER_TOOLS_CATEGORY = 'অন্যান্য';

// Order matters: earlier categories win (e.g. "Image to PDF" -> PDF ও ফাইল,
// "Text to File" -> PDF ও ফাইল, "WP Chat Opener" -> যোগাযোগ).
export const TOOL_CATEGORY_KEYWORDS: { category: string; keywords: string[] }[] = [
  {
    category: 'PDF ও ফাইল',
    keywords: ['pdf', 'zip', 'file', 'locker', 'converter file', 'ফাইল', 'পিডিএফ'],
  },
  {
    category: 'যোগাযোগ',
    keywords: ['whatsapp', 'wp chat', 'chat opener', 'sms', 'mail', 'qr', 'যোগাযোগ', 'মেসেজ', 'হোয়াটসঅ্যাপ'],
  },
  {
    category: 'ছবি',
    keywords: ['image', 'photo', 'bg', 'background', 'metadata', 'gallery', 'frame', 'uploader', 'ছবি', 'ফটো', 'গ্যালারি'],
  },
  {
    category: 'ডেভেলপার',
    keywords: ['html', 'code', 'runner', 'developer', 'en2en', 'api', 'ডেভেলপার', 'কোড'],
  },
  {
    category: 'টেক্সট',
    keywords: ['text', 'emoji', 'repeat', 'bio', 'টেক্সট', 'বায়ো', 'ইমোজি'],
  },
  {
    category: 'মজার টুল',
    keywords: ['age', 'calculator', 'weather', 'game', 'fun', 'বয়স', 'আবহাওয়া', 'মজা', 'ক্যালকুলেটর'],
  },
];

// Generic subtitle stamped on many default services; it must not pull
// every tool into the ছবি category.
const GENERIC_SUBTITLES = ['ফটো ও মেমোরিজ', 'photo & memories'];

function normalize(text: string): string {
  return (text || '').toLowerCase().trim();
}

function keywordMatches(haystack: string, keyword: string): boolean {
  const kw = normalize(keyword);
  if (!kw) return false;
  if (kw.includes(' ')) return haystack.includes(kw);
  // Word-ish match so "age" does not match "image"/"page" and "bg"
  // does not match inside other words; longer keywords may prefix-match
  // ("image" -> "images", "repeat" -> "repeater").
  const words = haystack.split(/[^a-z0-9\u0980-\u09FF]+/).filter(Boolean);
  return words.some((w) => w === kw || (kw.length >= 4 && w.startsWith(kw)));
}

function inferFromText(text: string): string | null {
  const haystack = normalize(text);
  if (!haystack) return null;
  for (const { category, keywords } of TOOL_CATEGORY_KEYWORDS) {
    if (keywords.some((kw) => keywordMatches(haystack, kw))) return category;
  }
  return null;
}

export function inferToolCategory(tool: ToolLike): string {
  const fromTitle = inferFromText(tool?.title || '');
  if (fromTitle) return fromTitle;
  let subtitle = normalize(tool?.subtitle || '');
  for (const generic of GENERIC_SUBTITLES) {
    subtitle = subtitle.split(generic).join(' ');
  }
  return inferFromText(subtitle) || OTHER_TOOLS_CATEGORY;
}

/** Categories that actually have tools, in canonical order, সব first. */
export function toolCategories<T extends ToolLike>(tools: T[]): string[] {
  const present = new Set((tools || []).map((t) => inferToolCategory(t)));
  const ordered = TOOL_CATEGORY_KEYWORDS.map((c) => c.category).filter((c) => present.has(c));
  if (present.has(OTHER_TOOLS_CATEGORY)) ordered.push(OTHER_TOOLS_CATEGORY);
  return [ALL_TOOLS_CATEGORY, ...ordered];
}

export function toolMatchesQuery(tool: ToolLike, query: string, category: string): boolean {
  if (category && category !== ALL_TOOLS_CATEGORY && inferToolCategory(tool) !== category) {
    return false;
  }
  const q = normalize(query);
  if (!q) return true;
  const haystack = normalize(
    `${tool?.title || ''} ${tool?.subtitle || ''} ${inferToolCategory(tool)}`
  );
  // Every typed word must appear (so "image pdf" narrows, not widens).
  return q.split(/\s+/).filter(Boolean).every((token) => haystack.includes(token));
}

export function filterTools<T extends ToolLike>(tools: T[], query: string, category: string): T[] {
  return (tools || []).filter((t) => toolMatchesQuery(t, query, category));
}

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
export function toBengaliDigits(num: number): string {
  return String(num).replace(/[0-9]/g, (d) => BENGALI_DIGITS[Number(d)]);
}

/** Search UI only earns its space once there are enough tools to search. */
export const TOOL_SEARCH_MIN_SERVICES = 6;

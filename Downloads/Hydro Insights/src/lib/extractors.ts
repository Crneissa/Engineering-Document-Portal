import type { PageText } from "./storage";

export interface ExtractionHit {
  value: string;
  page: number;
  context: string;
}

export type ExtractorKey =
  | "workOrders"
  | "siteIds"
  | "crqNumbers"
  | "projectNumbers"
  | "equipment"
  | "dates"
  | "locations"
  | "emails"
  | "phones";

export const EXTRACTORS: Record<
  ExtractorKey,
  { label: string; description: string; pattern: RegExp }
> = {
  workOrders: {
    label: "Work Orders",
    description: "WO / Work Order numbers",
    pattern: /\b(?:WO|W\/O|Work\s*Order)[\s#:-]*([A-Z0-9-]{4,20})\b/gi,
  },
  siteIds: {
    label: "Site IDs",
    description: "Site / Station codes",
    pattern: /\b(?:Site|Station|STN)[\s#:-]*([A-Z0-9-]{3,15})\b/gi,
  },
  crqNumbers: {
    label: "CRQ Numbers",
    description: "Change request IDs",
    pattern: /\bCRQ[\s#:-]*([A-Z0-9-]{4,20})\b/gi,
  },
  projectNumbers: {
    label: "Project Numbers",
    description: "Project / PRJ identifiers",
    pattern: /\b(?:PRJ|Project)[\s#:-]*([A-Z0-9-]{3,20})\b/gi,
  },
  equipment: {
    label: "Equipment",
    description: "Transformers, breakers, switches",
    pattern:
      /\b(?:Transformer|Breaker|Switch|Recloser|Regulator|Capacitor|Relay)[\s#:-]*([A-Z0-9-]{2,20})?\b/gi,
  },
  dates: {
    label: "Dates",
    description: "ISO, slash and long-form dates",
    pattern:
      /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi,
  },
  locations: {
    label: "Locations / Addresses",
    description: "Street addresses",
    pattern:
      /\b\d{1,6}\s+[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)*\s+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Highway|Hwy)\b\.?/gi,
  },
  emails: {
    label: "Contacts (Email)",
    description: "Email addresses",
    pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  },
  phones: {
    label: "Contacts (Phone)",
    description: "Phone numbers",
    pattern: /\b(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
  },
};

export function extract(pages: PageText[], pattern: RegExp): ExtractionHit[] {
  const hits: ExtractionHit[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(p.text)) !== null) {
      const value = m[0].trim();
      const key = `${p.page}::${value.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const start = Math.max(0, m.index - 40);
      const end = Math.min(p.text.length, m.index + value.length + 40);
      const context = p.text.slice(start, end).replace(/\s+/g, " ").trim();
      hits.push({ value, page: p.page, context });
    }
  }
  return hits;
}

export interface SearchHit {
  page: number;
  context: string;
  index: number;
}

export function searchPages(pages: PageText[], query: string): SearchHit[] {
  if (!query.trim()) return [];
  const q = query.toLowerCase();
  const hits: SearchHit[] = [];
  for (const p of pages) {
    const lower = p.text.toLowerCase();
    let from = 0;
    while (true) {
      const idx = lower.indexOf(q, from);
      if (idx === -1) break;
      const start = Math.max(0, idx - 50);
      const end = Math.min(p.text.length, idx + q.length + 50);
      hits.push({
        page: p.page,
        index: idx,
        context: p.text.slice(start, end).replace(/\s+/g, " ").trim(),
      });
      from = idx + q.length;
    }
  }
  return hits;
}

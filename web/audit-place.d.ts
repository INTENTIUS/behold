export interface AuditPlaceNode {
  id: string;
  kind?: string;
  attrs?: Record<string, unknown>;
  sourceLoc?: { file?: string; line?: number };
}
export interface AuditPlaceFinding {
  checkId: string;
  severity: string;
  message: string;
  file: string;
  entity?: string;
  line?: number;
  lexicon: string;
}
export type AuditPlace = { node: string; why?: undefined } | { node?: undefined; why: string };
export function placeAudit(finding: AuditPlaceFinding, nodes: readonly AuditPlaceNode[]): AuditPlace;
export function auditMarks(report: { findings: readonly AuditPlaceFinding[] } | null, nodes: readonly AuditPlaceNode[]): { cards: Record<string, { ruleId: string; message: string; severity: string }[]>; places: AuditPlace[] };

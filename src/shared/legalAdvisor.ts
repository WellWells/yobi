export const LEGAL_ADVISOR_SKILL = 'legal-advisor';
export const LEGAL_INTAKE_MAX_CHARS = 12_000;

export type LegalConsultationResult = { ok: true; answer: string } | { ok: false; error: string };

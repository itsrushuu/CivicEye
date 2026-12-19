export type ReportStatus = "OPEN" | "DISPATCHED" | "RESOLVED";

export type HazardCategory =
  | "Pothole"
  | "Open Manhole"
  | "Live Wire / Broken Streetlight"
  | "Fallen Branch"
  | "Garbage Dump"
  | "Water Leak"
  | "Other";

export interface Report {
  id: string;
  ticket_code: string;
  title: string;
  description: string | null;
  category: HazardCategory | string;
  department: string;
  severity_score: number;
  report_count: number;
  status: ReportStatus;
  before_image_url: string | null;
  after_image_url: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  audit_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReportSubmissionResponse extends Report {
  merged: boolean;
}

export interface ProofOfFixAudit {
  is_fixed: boolean;
  confidence: number;
  audit_note: string;
}

export interface ResolveReportResponse {
  audit: ProofOfFixAudit;
  report: Report;
}

export const DEPARTMENTS = [
  "Roads & Infrastructure",
  "Water & Drainage Dept",
  "Electrical Dept",
  "Parks & Forestry",
  "Sanitation Dept",
  "General Municipal Works",
] as const;

export const NASHIK_PRESETS = [
  { label: "College Road", lat: 19.9975, lng: 73.7605 },
  { label: "Gangapur Road", lat: 20.0110, lng: 73.7580 },
  { label: "Panchavati", lat: 20.0085, lng: 73.7940 },
  { label: "CBS Nashik", lat: 19.9970, lng: 73.7820 },
  { label: "Indira Nagar", lat: 19.9720, lng: 73.7760 },
  { label: "Nashik Road", lat: 19.9560, lng: 73.8350 },
  { label: "Satpur", lat: 20.0040, lng: 73.7290 },
  { label: "Cidco", lat: 19.9690, lng: 73.7520 },
] as const;

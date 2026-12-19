import type {
  Report,
  ReportSubmissionResponse,
  ResolveReportResponse,
} from "./types";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "http://localhost:8000";

export function getImageUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
    return url;
  }
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d: { msg?: string }) => d.msg || String(d)).join(", ");
    }
  } catch {
    // ignore JSON parse failure
  }
  return `Request failed with status ${res.status}`;
}

export async function fetchReports(filters?: {
  status?: string;
  department?: string;
  category?: string;
  lat?: number;
  lng?: number;
  radius_km?: number;
}): Promise<Report[]> {
  const params = new URLSearchParams();
  if (filters?.status) params.set("status", filters.status);
  if (filters?.department) params.set("department", filters.department);
  if (filters?.category) params.set("category", filters.category);
  if (filters?.lat !== undefined && filters?.lng !== undefined) {
    params.set("lat", String(filters.lat));
    params.set("lng", String(filters.lng));
    if (filters.radius_km !== undefined) {
      params.set("radius_km", String(filters.radius_km));
    }
  }

  const query = params.toString();
  const res = await fetch(`${API_URL}/api/reports${query ? `?${query}` : ""}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return res.json();
}

export async function submitReport(formData: FormData): Promise<ReportSubmissionResponse> {
  const res = await fetch(`${API_URL}/api/reports`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return res.json();
}

export async function dispatchReport(
  reportId: string,
  auditNote?: string
): Promise<Report> {
  const res = await fetch(`${API_URL}/api/reports/${reportId}/dispatch`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(auditNote ? { audit_note: auditNote } : {}),
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return res.json();
}

export async function resolveReport(
  reportId: string,
  afterImage: File
): Promise<ResolveReportResponse> {
  const formData = new FormData();
  formData.append("after_image", afterImage);

  const res = await fetch(`${API_URL}/api/reports/${reportId}/resolve`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return res.json();
}

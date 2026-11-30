import type {
  AdvisorRequest, AdvisorResponse, CourseAdvice, CourseAdviceRequest, CourseList,
  DestinationsRequest, DestinationsResponse, TrailsRequest, TrailsResponse,
} from "./contract";

/** The API could not be reached, or careers.db has not been built (HTTP 503). */
export class PathwaysUnavailable extends Error {}

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

async function call<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/pathways/${path}`, { ...init, signal, cache: "no-store" });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new PathwaysUnavailable("We couldn’t reach the local API.");
  }
  if (response.status === 503) throw new PathwaysUnavailable("Career data is not built yet.");
  if (!response.ok) {
    let detail = "";
    try {
      const payload = await response.json() as { detail?: unknown };
      if (typeof payload.detail === "string") detail = payload.detail;
    } catch { /* keep the generic message */ }
    throw new Error(detail || "That request could not be completed.");
  }
  return response.json() as Promise<T>;
}

function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return call<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, signal);
}

/** Ranked career cards for the destination screen. */
export async function loadDestinations(request: DestinationsRequest, signal?: AbortSignal): Promise<DestinationsResponse> {
  const data = await post<DestinationsResponse>("destinations", request, signal);
  if (!data || !Array.isArray(data.results) || !data.source) throw new Error("The career list came back in an unexpected shape.");
  return data;
}

/** The trails to one occupation, each priced under all four study options. */
export async function loadTrails(request: TrailsRequest, signal?: AbortSignal): Promise<TrailsResponse> {
  const data = await post<TrailsResponse>("trails", request, signal);
  if (!data || !data.occupation || !Array.isArray(data.trails) || !Array.isArray(data.higher_runs) || !Array.isArray(data.assumptions) || !Array.isArray(data.sources)) {
    throw new Error("The trails came back in an unexpected shape.");
  }
  return data;
}

/** The advisor's take. Sends the profile's skills and priorities to the model when one is configured. */
export function loadAdvisor(request: AdvisorRequest, signal?: AbortSignal): Promise<AdvisorResponse> {
  return post<AdvisorResponse>("advisor", request, signal);
}

export function readCourseText(text: string, signal?: AbortSignal): Promise<CourseList> {
  return post<CourseList>("courses/read-text", { text }, signal);
}

/** Why this file cannot be sent, or null when it can. */
export function validateCourseImage(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Choose a PNG, JPG, or WebP image.";
  if (!file.size) return "This image is empty. Choose another one or paste the list instead.";
  if (file.size > IMAGE_MAX_BYTES) return "Choose an image smaller than 5 MB, or paste the list instead.";
  return null;
}

export function readCourseImage(file: File, signal?: AbortSignal): Promise<CourseList> {
  const form = new FormData();
  form.append("file", file);
  return call<CourseList>("courses/read-image", { method: "POST", body: form }, signal);
}

export function adviseCourses(request: CourseAdviceRequest, signal?: AbortSignal): Promise<CourseAdvice> {
  return post<CourseAdvice>("courses/advise", request, signal);
}

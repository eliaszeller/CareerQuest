import type {
  AdvisorRequest, AdvisorResponse, CourseAdvice, CourseAdviceRequest, CourseList,
  DestinationsRequest, DestinationsResponse, TrailsRequest, TrailsResponse,
} from "./contract";
import { readAdvisor, readCourseAdvice, readCourseList, readDestinations, readTrails, ShapeError } from "./guards";

/**
 * Why a pathways request did not produce an answer.
 * - network: nothing answered (offline, backend stopped, a gateway in between gave up)
 * - timeout: no answer within REQUEST_TIMEOUT_MS
 * - cancelled: the student pressed Cancel
 * - not_built: HTTP 503, careers.db has not been built
 * - not_found: HTTP 404 on a route that looks up one career
 * - server: any other failure, including a reply we could not read
 */
export type ProblemKind = "network" | "timeout" | "cancelled" | "not_built" | "not_found" | "server";

export class PathwaysError extends Error {
  readonly kind: ProblemKind;
  constructor(kind: ProblemKind) {
    super(`Pathways request failed: ${kind}`);
    this.name = "PathwaysError";
    this.kind = kind;
  }
}

/** Any thrown value as a PathwaysError, so screens only ever handle one kind of failure. */
export function asProblem(reason: unknown): PathwaysError {
  return reason instanceof PathwaysError ? reason : new PathwaysError("server");
}

export const REQUEST_TIMEOUT_MS = 20_000;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** The most text POST /courses/read-text accepts (MAX_COURSE_TEXT in the backend schema). */
export const COURSE_TEXT_LIMIT = 20_000;

/** Routes where 404 means "no occupation has that code". Anywhere else it is a broken route. */
const CAREER_ROUTES = ["trails", "advisor", "courses/advise"];

async function call(path: string, init: RequestInit, signal?: AbortSignal): Promise<unknown> {
  const request = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; request.abort(); }, REQUEST_TIMEOUT_MS);
  const cancel = () => request.abort();
  if (signal?.aborted) request.abort();
  signal?.addEventListener("abort", cancel);
  const stopped = () => new PathwaysError(signal?.aborted ? "cancelled" : timedOut ? "timeout" : "network");
  try {
    let response: Response;
    try {
      response = await fetch(`/api/v1/pathways/${path}`, { ...init, signal: request.signal, cache: "no-store" });
    } catch {
      throw stopped();
    }
    if (response.status === 503) throw new PathwaysError("not_built");
    if (response.status === 502 || response.status === 504) throw new PathwaysError("network");
    if (response.status === 404 && CAREER_ROUTES.includes(path)) throw new PathwaysError("not_found");
    if (!response.ok) throw new PathwaysError("server");
    try {
      return await response.json() as unknown;
    } catch {
      // The body stopped arriving (timeout or Cancel), or it was not JSON at all.
      throw request.signal.aborted ? stopped() : new PathwaysError("server");
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

function post(path: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
  return call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, signal);
}

/** Check a reply before any screen sees it. A reply of the wrong shape is a server problem. */
function checked<T>(read: (value: unknown) => T, value: unknown): T {
  try {
    return read(value);
  } catch (reason) {
    if (reason instanceof ShapeError) console.warn(`CareerQuest: the server’s reply was not in the expected shape. ${reason.message}`);
    throw new PathwaysError("server");
  }
}

/** Ranked career cards for the destination screen. */
export async function loadDestinations(request: DestinationsRequest, signal?: AbortSignal): Promise<DestinationsResponse> {
  return checked(readDestinations, await post("destinations", request, signal));
}

/** The trails to one occupation, each priced under all four study options. */
export async function loadTrails(request: TrailsRequest, signal?: AbortSignal): Promise<TrailsResponse> {
  return checked(readTrails, await post("trails", request, signal));
}

/** The advisor's take. Sends the profile's skills and priorities to the model when one is configured. */
export async function loadAdvisor(request: AdvisorRequest, signal?: AbortSignal): Promise<AdvisorResponse> {
  return checked(readAdvisor, await post("advisor", request, signal));
}

export async function readCourseText(text: string, signal?: AbortSignal): Promise<CourseList> {
  return checked(readCourseList, await post("courses/read-text", { text }, signal));
}

/** Why this file cannot be sent, or null when it can. */
export function validateCourseImage(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Choose a PNG, JPG, or WebP image.";
  if (!file.size) return "This image is empty. Choose another one or paste the list instead.";
  if (file.size > IMAGE_MAX_BYTES) return "Choose an image smaller than 5 MB, or paste the list instead.";
  return null;
}

export async function readCourseImage(file: File, signal?: AbortSignal): Promise<CourseList> {
  const form = new FormData();
  form.append("file", file);
  return checked(readCourseList, await call("courses/read-image", { method: "POST", body: form }, signal));
}

export async function adviseCourses(request: CourseAdviceRequest, signal?: AbortSignal): Promise<CourseAdvice> {
  return checked(readCourseAdvice, await post("courses/advise", request, signal));
}

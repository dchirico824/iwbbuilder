import { getEnv, type AppEnv } from "../env";
import { clearSfSession, getSfSession, type SfSession } from "./jwt";

export class SfApiError extends Error {
  constructor(
    public status: number,
    public errors: unknown,
  ) {
    super(`Salesforce API ${status}: ${JSON.stringify(errors)}`);
  }
}

/** Every call runs as the signed-in user (JWT `sub`), so Salesforce sharing and validation rules apply. */
export class SfClient {
  constructor(
    private env: AppEnv,
    private username: string,
  ) {}

  static forUser(username: string) {
    return new SfClient(getEnv(), username);
  }

  session(): Promise<SfSession> {
    return getSfSession(this.env, this.username);
  }

  private async request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
    const s = await this.session();
    const res = await fetch(`${s.instanceUrl}/services/data/${this.env.SF_API_VERSION}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${s.accessToken}`, "Content-Type": "application/json", ...init.headers },
    });
    if (res.status === 401 && retry) {
      await clearSfSession(this.env, this.username);
      return this.request<T>(path, init, false);
    }
    if (res.status === 204) return undefined as T;
    const body = await res.json();
    if (!res.ok) throw new SfApiError(res.status, body);
    return body as T;
  }

  async query<T>(soql: string): Promise<T[]> {
    const out: T[] = [];
    let next: string | null = `/query?q=${encodeURIComponent(soql)}`;
    while (next) {
      const page: { records: T[]; nextRecordsUrl?: string } = await this.request(next);
      out.push(...page.records);
      next = page.nextRecordsUrl ? page.nextRecordsUrl.replace(/^\/services\/data\/[^/]+/, "") : null;
    }
    return out;
  }

  update(sobject: string, id: string, fields: Record<string, unknown>): Promise<void> {
    return this.request(`/sobjects/${sobject}/${id}`, { method: "PATCH", body: JSON.stringify(fields) });
  }

  create(sobject: string, fields: Record<string, unknown>): Promise<{ id: string }> {
    return this.request(`/sobjects/${sobject}`, { method: "POST", body: JSON.stringify(fields) });
  }
}

/** Escape a value for a SOQL string literal. */
export function soqlString(v: string): string {
  return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

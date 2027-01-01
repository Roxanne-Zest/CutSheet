import { APP_NAME } from "./app";

// This branch rehearses purchases only. Neither the query string nor a return
// from a checkout can grant access. All other sessions remain free.
export function licencePreview(): boolean {
  return typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("licence") === "preview";
}

const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const checkoutPattern = /^https:\/\/(?:sandbox|sandbox-api|sandbox-buy|buy\.sandbox)\.polar\.sh\/[a-z0-9_/-]+$/i;

export function sandboxConfig() {
  const organization = import.meta.env.VITE_POLAR_SANDBOX_ORGANIZATION_ID;
  const benefit = import.meta.env.VITE_POLAR_SANDBOX_BENEFIT_ID;
  const checkout = import.meta.env.VITE_POLAR_SANDBOX_CHECKOUT_LINK;
  const slug = import.meta.env.VITE_POLAR_SANDBOX_SLUG;
  if (!idPattern.test(organization) || !idPattern.test(benefit) ||
      !checkoutPattern.test(checkout) || !slug || !/^[a-z0-9-]+$/.test(slug)) return null;
  return {
    organization, benefit, checkout,
    portal: `https://sandbox.polar.sh/${slug}/portal`,
    storage: `polar.sandbox.${organization}.${benefit}`,
  };
}

type Config = NonNullable<ReturnType<typeof sandboxConfig>>;
type Activation = { key: string; id: string };

export function savedActivation(config: Config): Activation | null {
  try {
    const data = JSON.parse(localStorage.getItem(config.storage) ?? "null");
    if (typeof data?.key === "string" && data.key && idPattern.test(data.id)) {
      return { key: data.key, id: data.id };
    }
  } catch { /* Browser storage may be unavailable. */ }
  return null;
}

class LicenceError extends Error {}

export function licenceMessage(error: unknown): string {
  // Do not echo responses, credentials or browser exceptions.
  return error instanceof LicenceError ? error.message :
    "Couldn’t reach the test service. Check your connection and try again. You can manage existing activations in the portal.";
}

async function request(action: "activate" | "validate" | "deactivate", body: Record<string, string>, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(12000);
  const response = await fetch(`/api/polar-sandbox/${action}`, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    referrerPolicy: "no-referrer", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { "Content-Type": "application/json", "Polar-Version": "2026-10" },
    body: JSON.stringify(body),
  });
  if (action === "deactivate" && response.status === 204) return null;
  if (response.status === 403 && action === "activate") {
    throw new LicenceError("Check your test key or free an activation in the portal. The limit is three browsers.");
  }
  if (response.status === 404 || response.status === 422) {
    throw new LicenceError("This test key or activation is no longer valid. Check your key in the portal.");
  }
  if (!response.ok || action === "deactivate") throw new LicenceError("The test service could not confirm your request. Please retry.");
  return response.json();
}

function matches(config: Config, grant: unknown): boolean {
  if (!grant || typeof grant !== "object") return false;
  const data = grant as Record<string, unknown>;
  return data.status === "granted" && data.organization_id === config.organization &&
    data.benefit_id === config.benefit && data.limit_activations === 3 && data.expires_at === null;
}

async function release(config: Config, activation: Activation) {
  await request("deactivate", {
    key: activation.key, organization_id: config.organization, activation_id: activation.id,
  });
}

export async function activate(config: Config, input: string) {
  const key = input.trim();
  if (!key || /\s/.test(key) || key.length > 200) throw new LicenceError("Enter a valid test key.");
  if (savedActivation(config)) throw new LicenceError("This browser already has an activation. Release it first.");
  const result = await request("activate", {
    key, organization_id: config.organization, label: `${APP_NAME} · ${crypto.randomUUID().slice(0, 6)}`,
  });
  if (!idPattern.test(result?.id)) throw new LicenceError("No activation ID was returned. Check the portal before trying again.");
  const record = { key, id: result.id };
  try {
    if (!matches(config, result.license_key)) throw new LicenceError("This key does not match the three-browser test licence.");
    if (savedActivation(config)) throw new LicenceError("Another tab has already activated this browser.");
    localStorage.setItem(config.storage, JSON.stringify(record));
  } catch (error) {
    // A failed local save must not silently consume a slot.
    try {
      await release(config, record);
    } catch {
      throw new LicenceError("Couldn’t save this activation. Release it in the portal before trying again.");
    }
    if (error instanceof LicenceError) throw error;
    throw new LicenceError("Allow site storage to save this key. The test activation has been released.");
  }
}

export async function deactivate(config: Config) {
  const stored = savedActivation(config);
  if (stored) {
    await release(config, stored);
    if (stored.id === savedActivation(config)?.id) localStorage.removeItem(config.storage);
  }
}

export async function validate(config: Config, signal?: AbortSignal) {
  const stored = savedActivation(config);
  if (!stored) return false;
  const result = await request("validate", {
    key: stored.key, organization_id: config.organization,
    benefit_id: config.benefit, activation_id: stored.id,
  }, signal);
  if (!matches(config, result) || result.activation?.id !== stored.id ||
      stored.id !== savedActivation(config)?.id) {
    throw new LicenceError("This activation is no longer valid for this browser. Check the portal.");
  }
  return true;
}

export const LICENCE_EVENT = "studio:licence";
function show(message: string) {
  window.dispatchEvent(new CustomEvent(LICENCE_EVENT, { detail: message }));
}
export function openLicence() {
  show("");
}

let checking = false;
export async function authoriseExport(signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  if (!licencePreview()) return true;
  if (checking) return false;
  checking = true;
  try {
    const config = sandboxConfig();
    if (config && await validate(config, signal)) return !signal?.aborted && licencePreview();
    if (!signal?.aborted && licencePreview()) openLicence();
  } catch (error) {
    if (!signal?.aborted && licencePreview()) show(licenceMessage(error));
  } finally {
    checking = false;
  }
  return false;
}

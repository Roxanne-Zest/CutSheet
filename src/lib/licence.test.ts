import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_NAME, LEGACY_ACTIVATION_PREFIX } from "./app";
import {
  activate, authoriseExport, deactivate, licenceMessage, licencePreview,
  sandboxConfig, savedActivation, validate,
} from "./licence";

const organization = "fe1f82a9-7019-4168-8815-58bc864ae4e4";
const benefit = "53812811-edc3-49fc-9731-2d4c7e3d0881";
const id = "d050251a-96cd-4052-9d93-b88f23de748c";
const key = "DUMMY-TEST-KEY";
const grant = { status: "granted", organization_id: organization, benefit_id: benefit, limit_activations: 3, expires_at: null };
const granted = () => Response.json({ ...grant, activation: { id } });
const created = () => Response.json({ id, license_key: grant }, { status: 201 });
const released = () => new Response(null, { status: 204 });
const network = vi.fn<typeof fetch>();
const storage = new Map<string, string>();
const dispatch = vi.fn();

beforeEach(() => {
  network.mockReset();
  dispatch.mockReset();
  storage.clear();
  vi.stubGlobal("window", { location: { search: "?licence=preview" }, dispatchEvent: dispatch });
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  });
  vi.stubEnv("VITE_POLAR_SANDBOX_ORGANIZATION_ID", organization);
  vi.stubEnv("VITE_POLAR_SANDBOX_BENEFIT_ID", benefit);
  vi.stubEnv("VITE_POLAR_SANDBOX_SLUG", "test-studio");
  vi.stubEnv("VITE_POLAR_SANDBOX_CHECKOUT_LINK", "https://sandbox.polar.sh/checkout/test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("opt-in Polar sandbox", () => {
  it("leaves the normal preview free and ignores forged checkout success", async () => {
    window.location.search = "?success=true";
    expect(licencePreview()).toBe(false);
    expect(await authoriseExport()).toBe(true);
    window.location.search = "?licence=preview&success=true";
    expect(await authoriseExport()).toBe(false);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(network).not.toHaveBeenCalled();
  });

  it.each(["", "https://buy.polar.sh/real", "https://sandbox.polar.sh.fake.example/test",
    "https://sandbox.polar.sh@test.example/key", "http://sandbox.polar.sh/key"])(
    "does not accept a missing or unsafe checkout URL %s", async (link) => {
      vi.stubEnv("VITE_POLAR_SANDBOX_CHECKOUT_LINK", link);
      expect(sandboxConfig()).toBeNull();
      expect(await authoriseExport()).toBe(false);
      expect(network).not.toHaveBeenCalled();
    },
  );

  it("confirms the product and browser for every export, then honours revocation", async () => {
    const config = sandboxConfig()!;
    network.mockResolvedValueOnce(created()).mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(Response.json({}, { status: 404 }));
    await activate(config, "  " + key + " ");
    const { label } = JSON.parse(network.mock.calls[0][1]!.body as string);
    expect(label.startsWith(APP_NAME + " · ")).toBe(true);
    expect(savedActivation(config)).toEqual({ id, key, label });
    expect(await authoriseExport()).toBe(true);
    expect(await authoriseExport()).toBe(false);
    expect(network.mock.calls.map(([path]) => path)).toEqual([
      "/api/polar-sandbox/activate", "/api/polar-sandbox/validate", "/api/polar-sandbox/validate",
    ]);
    const request = network.mock.calls[1][1]!;
    expect(request.credentials).toBe("omit");
    expect(JSON.parse(request.body as string)).toEqual({
      key, activation_id: id, organization_id: organization, benefit_id: benefit,
    });
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain(key);
    expect(dispatch.mock.calls[0][0].detail.invalidActivationId).toBe(id);
  });

  it.each([APP_NAME + " · ", LEGACY_ACTIVATION_PREFIX])("recovers and keeps the original %s browser label", async prefix => {
    const config = sandboxConfig()!;
    storage.set(config.storage, JSON.stringify({ id, key }));
    const label = prefix + "123abc";
    network.mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(Response.json({ ...grant, activation: { id, label } }));
    expect(await validate(config)).toBe(true);
    expect(savedActivation(config)?.label).toBeUndefined();
    expect(await validate(config)).toBe(true);
    expect(savedActivation(config)).toEqual({ id, key, label });
  });

  it("does not display unrecognised browser names or malformed labels", () => {
    const config = sandboxConfig()!;
    for (const label of ["Other · 123abc", LEGACY_ACTIVATION_PREFIX + "123abc!", APP_NAME + " · 123ab", 42]) {
      storage.set(config.storage, JSON.stringify({ id, key, label }));
      expect(savedActivation(config)?.label).toBeUndefined();
    }
  });

  it("keeps a newer activation if an older dialog tries to release it", async () => {
    const config = sandboxConfig()!;
    storage.set(config.storage, JSON.stringify({ id, key }));
    await expect(deactivate(config, "stale-id")).rejects.toThrow(/another tab/);
    expect(network).not.toHaveBeenCalled();
    expect(savedActivation(config)?.id).toBe(id);
  });

  it("never offers to forget a stored key for intermittent or unconfirmed failures", async () => {
    const config = sandboxConfig()!;
    storage.set(config.storage, JSON.stringify({ id, key }));
    network.mockRejectedValueOnce(new Error(key))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(new Response("Proxy not found", { status: 404 }))
      .mockResolvedValueOnce(Response.json({}, { status: 422 }))
      .mockResolvedValueOnce(granted());
    for (let i = 0; i < 4; ++i) {
      expect(await authoriseExport()).toBe(false);
      expect(dispatch.mock.calls[i][0].detail.invalidActivationId).toBeUndefined();
      expect(savedActivation(config)?.id).toBe(id);
    }
    expect(await authoriseExport()).toBe(true);
  });

  it("releases accidental activations for other products and never saves them", async () => {
    const config = sandboxConfig()!;
    network.mockResolvedValueOnce(Response.json({ id, license_key: { ...grant, benefit_id: "wrong" } }))
      .mockResolvedValueOnce(released());
    await expect(activate(config, key)).rejects.toThrow(/match/);
    expect(savedActivation(config)).toBeNull();
    expect(network.mock.calls[1][0]).toBe("/api/polar-sandbox/deactivate");
  });

  it("fails closed on a browser mismatch or an outage and supports a retry", async () => {
    const config = sandboxConfig()!;
    network.mockResolvedValueOnce(created())
      .mockResolvedValueOnce(Response.json({ ...grant, activation: { id: "wrong" } }))
      .mockRejectedValueOnce(new Error(key)).mockResolvedValueOnce(granted());
    await activate(config, key);
    expect(await authoriseExport()).toBe(false);
    expect(await authoriseExport()).toBe(false);
    expect(licenceMessage(new Error(key))).not.toContain(key);
    expect(await authoriseExport()).toBe(true);
  });

  it("cancels a slow export check without opening a late prompt or holding up a retry", async () => {
    const config = sandboxConfig()!;
    network.mockResolvedValueOnce(created())
      .mockImplementationOnce((_path, options) => new Promise((_resolve, reject) => {
        options!.signal!.addEventListener("abort", () => reject(new Error("cancelled")));
      }))
      .mockResolvedValueOnce(granted());
    await activate(config, key);
    const job = new AbortController();
    const check = authoriseExport(job.signal);
    job.abort();
    expect(await check).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    expect(await authoriseExport()).toBe(true);
  });

  it("keeps activation on failed release, then clears it when confirmed", async () => {
    const config = sandboxConfig()!;
    network.mockResolvedValueOnce(created()).mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(released());
    await activate(config, key);
    await expect(activate(config, key)).rejects.toThrow(/already/);
    await expect(deactivate(config)).rejects.toThrow();
    expect(savedActivation(config)?.id).toEqual(id);
    await deactivate(config);
    expect(await validate(config)).toBe(false);
    expect(savedActivation(config)).toBeNull();
  });

  it("handles the activation limit without recording an unlock", async () => {
    const config = sandboxConfig()!;
    network.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(activate(config, key)).rejects.toThrow(/limit/);
    expect(savedActivation(config)).toBeNull();
  });
});

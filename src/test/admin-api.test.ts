import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  handleCreateAdminAd,
  handleCreateAdminAnnouncement,
  handleCreateAdminTrain,
  handleDeleteAdminTrain,
  handleGetAdminOverview,
  handleGetPublicConfig,
  handleListAdminTrains,
  handleUpdateAdminSettings,
  handleUpdateAdminTrain,
  readAdminJsonBody,
  type AdminDbOperations,
  type AdminHandlerDeps,
} from "@/lib/railkural/admin-api.server";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  EMPTY_ANALYTICS_METRICS,
  adInputSchema,
  adPatchSchema,
  announcementInputSchema,
  announcementPatchSchema,
  isAnnouncementActiveAt,
  isValidAdminTrainNumber,
  type ManagedTrainRecord,
  type WebsiteSettingsRecord,
} from "@/lib/railkural/admin-types";
import { requireAdminSession } from "@/lib/railkural/auth.server";
import { DatabaseError, getPublicConfig, isValidScheduleRange } from "@/lib/railkural/db.server";

const ADMIN_EMAIL = "railkural2027@gmail.com";
const TEST_BASE = "https://railkural.example.test";

function makeInMemoryDb(): AdminDbOperations & { trains: ManagedTrainRecord[] } {
  const trains: ManagedTrainRecord[] = [];
  let settings: WebsiteSettingsRecord = {
    ...DEFAULT_PUBLIC_SETTINGS,
    features: { ...DEFAULT_FEATURE_FLAGS },
    updatedBy: null,
    version: 1,
  };

  return {
    trains,
    getAdminOverview: async () => ({
      databaseConfigured: true,
      stats: {
        totalTrains: trains.length,
        publishedTrains: trains.filter((t) => t.status === "published").length,
        draftTrains: trains.filter((t) => t.status === "draft").length,
        activeFeatures: 9,
        disabledFeatures: 0,
        activeAnnouncements: 0,
        totalAnnouncements: 0,
        totalAds: 0,
        enabledAds: 0,
        draftAds: 0,
        scheduledAds: 0,
        activeAds: 0,
        inactiveAds: 0,
      },
      recentActivity: [],
      analytics: EMPTY_ANALYTICS_METRICS,
    }),
    listTrains: async () => [...trains],
    createTrain: async (input) => {
      if (trains.some((t) => t.number === input.number)) {
        throw new DatabaseError(
          "A train with this number already exists.",
          "DUPLICATE_TRAIN_NUMBER",
          409,
        );
      }
      const created: ManagedTrainRecord = {
        id: "11111111-1111-4111-8111-111111111111",
        ...input,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      trains.push(created);
      return created;
    },
    updateTrain: async (id, patch) => {
      const idx = trains.findIndex((t) => t.id === id);
      if (idx === -1) throw new DatabaseError("Train not found.", "NOT_FOUND", 404);
      const current = trains[idx]!;
      const updated: ManagedTrainRecord = {
        ...current,
        number: patch.number ?? current.number,
        name: patch.name ?? current.name,
        origin: patch.origin ?? current.origin,
        destination: patch.destination ?? current.destination,
        via: patch.via ?? current.via,
        departs: patch.departs ?? current.departs,
        arrives: patch.arrives ?? current.arrives,
        platform: patch.platform !== undefined ? patch.platform : current.platform,
        coaches: patch.coaches ?? current.coaches,
        status: patch.status ?? current.status,
        updatedAt: new Date().toISOString(),
      };
      trains[idx] = updated;
      return updated;
    },
    deleteTrain: async (id) => {
      const idx = trains.findIndex((t) => t.id === id);
      if (idx === -1) throw new DatabaseError("Train not found.", "NOT_FOUND", 404);
      trains.splice(idx, 1);
      return { deleted: true, id };
    },
    getWebsiteSettings: async () => settings,
    updateWebsiteSettings: async (input, actorEmail) => {
      if (input.expectedVersion !== settings.version) {
        throw new DatabaseError(
          "Website settings changed since you loaded them. Refresh before saving again.",
          "CONFLICT",
          409,
        );
      }
      const { expectedVersion: _expectedVersion, ...nextSettings } = input;
      settings = {
        ...nextSettings,
        updatedBy: actorEmail,
        updatedAt: new Date().toISOString(),
        version: settings.version + 1,
      };
      return settings;
    },
    listAdvertisements: async () => [],
    createAdvertisement: async (input) => ({
      id: "22222222-2222-4222-8222-222222222222",
      ...input,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    updateAdvertisement: async () => {
      throw new DatabaseError("Not found.", "NOT_FOUND", 404);
    },
    deleteAdvertisement: async (id) => ({ deleted: true, id }),
    listAnnouncements: async () => [],
    createAnnouncement: async (input) => ({
      id: "33333333-3333-4333-8333-333333333333",
      ...input,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    updateAnnouncement: async () => {
      throw new DatabaseError("Not found.", "NOT_FOUND", 404);
    },
    deleteAnnouncement: async (id) => ({ deleted: true, id }),
    getPublicConfig: async () => ({
      configured: true,
      adsEnabled: false,
      settings: {
        websiteName: settings.websiteName,
        websiteTagline: settings.websiteTagline,
        maintenanceMode: settings.maintenanceMode,
        publicWebsiteNotice: settings.publicWebsiteNotice,
        defaultDisplayMode: settings.defaultDisplayMode,
        publicWebsiteStatus: settings.publicWebsiteStatus,
        features: settings.features,
        updatedAt: settings.updatedAt,
      },
      trains: trains
        .filter((t) => t.status === "published")
        .map(({ number, name, origin, destination, via, departs, arrives, platform, coaches }) => ({
          number,
          name,
          origin,
          destination,
          via,
          departs,
          arrives,
          platform,
          coaches,
        })),
      announcements: [],
      fetchedAt: new Date().toISOString(),
    }),
  };
}

function makeDeps(db: AdminDbOperations): AdminHandlerDeps {
  return {
    db,
    verifyOrigin: (req) => (req.headers.get("origin") === TEST_BASE ? TEST_BASE : null),
    requireAdmin: async () => ({
      ok: true,
      user: {
        id: "admin-1",
        name: "Admin",
        email: ADMIN_EMAIL,
        emailVerified: true,
        role: "admin",
        banned: false,
      },
      session: {
        id: "sess-1",
        userId: "admin-1",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  };
}

describe("requireAdminSession single-admin authorization", () => {
  const prevAuthUrl = process.env["NEON_AUTH_BASE_URL"];
  const prevEmail = process.env["ADMIN_ALLOWED_EMAIL"];

  beforeEach(() => {
    process.env["NEON_AUTH_BASE_URL"] = "https://auth.example.neon.tech/neondb/auth";
    process.env["ADMIN_ALLOWED_EMAIL"] = ADMIN_EMAIL;
  });

  afterEach(() => {
    process.env["NEON_AUTH_BASE_URL"] = prevAuthUrl;
    process.env["ADMIN_ALLOWED_EMAIL"] = prevEmail;
  });

  it("rejects unauthenticated request without session cookie with 401", async () => {
    const req = new Request(`${TEST_BASE}/api/admin/overview`, { method: "GET" });
    const res = await requireAdminSession(req, { fetchImpl: vi.fn() });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(401);
  });

  it("rejects wrong email, unverified email, non-admin role, and banned account with 403", async () => {
    const baseSession = {
      session: { id: "s1", userId: "u1", expiresAt: new Date(Date.now() + 60_000).toISOString() },
    };
    const cases = [
      { email: "other@example.com", emailVerified: true, role: "admin", banned: false },
      { email: ADMIN_EMAIL, emailVerified: false, role: "admin", banned: false },
      { email: ADMIN_EMAIL, emailVerified: true, role: "user", banned: false },
      { email: ADMIN_EMAIL, emailVerified: true, role: "admin", banned: true },
    ];

    for (const user of cases) {
      const fetchImpl = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ...baseSession, user: { id: "u1", name: "Test", ...user } }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
      const req = new Request(`${TEST_BASE}/api/admin/overview`, {
        headers: { Cookie: "__Secure-neon-auth.session_token=opaque" },
      });
      const res = await requireAdminSession(req, { fetchImpl });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.response.status).toBe(403);
    }
  });

  it("accepts verified, non-banned, allowlisted admin account", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          session: {
            id: "s1",
            userId: "u1",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
          user: {
            id: "u1",
            name: "Admin",
            email: ADMIN_EMAIL,
            emailVerified: true,
            role: "admin",
            banned: false,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const req = new Request(`${TEST_BASE}/api/admin/overview`, {
      headers: { Cookie: "__Secure-neon-auth.session_token=opaque" },
    });
    const res = await requireAdminSession(req, { fetchImpl });
    expect(res.ok).toBe(true);
  });
});

describe("Admin request body limits", () => {
  it("returns 408 and cancels a request body that stalls after headers", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request(`${TEST_BASE}/api/admin/trains`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      // Node's Request implementation requires duplex for streaming request bodies.
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const result = await readAdminJsonBody(request, 1024, 5);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(408);
      expect(await result.response.json()).toMatchObject({ code: "REQUEST_TIMEOUT" });
    }
    expect(cancelled).toBe(true);
  });
});

describe("Admin API handlers & public/private separation", () => {
  it("enforces no-store headers and no CORS on admin endpoints", async () => {
    const db = makeInMemoryDb();
    const res = await handleGetAdminOverview(
      new Request(`${TEST_BASE}/api/admin/overview`),
      makeDeps(db),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("rejects cross-origin mutations with 403", async () => {
    const db = makeInMemoryDb();
    const req = new Request(`${TEST_BASE}/api/admin/trains`, {
      method: "POST",
      headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const res = await handleCreateAdminTrain(req, makeDeps(db));
    expect(res.status).toBe(403);
  });

  it("supports train CRUD, preserves leading zeros, blocks duplicates, and separates drafts from public config", async () => {
    const db = makeInMemoryDb();
    const deps = makeDeps(db);

    expect(isValidAdminTrainNumber("02635")).toBe(true);
    expect(isValidAdminTrainNumber("123")).toBe(false);

    const createReq = new Request(`${TEST_BASE}/api/admin/trains`, {
      method: "POST",
      headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
      body: JSON.stringify({
        number: "02635",
        name: "Special Vaigai Express",
        origin: "Chennai Egmore",
        destination: "Madurai Junction",
        via: ["Villupuram", "Tiruchirappalli"],
        departs: "13:50",
        arrives: "21:15",
        platform: 2,
        coaches: ["D1", "C1"],
        status: "draft",
      }),
    });
    const createdRes = await handleCreateAdminTrain(createReq, deps);
    expect(createdRes.status).toBe(201);
    const createdBody = (await createdRes.json()) as { train: ManagedTrainRecord };
    expect(createdBody.train.number).toBe("02635");

    // Duplicate rejected with 409
    const dupRes = await handleCreateAdminTrain(
      new Request(`${TEST_BASE}/api/admin/trains`, {
        method: "POST",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({
          number: "02635",
          name: "Duplicate Train",
          origin: "A1",
          destination: "B1",
          via: [],
          departs: "",
          arrives: "",
          platform: null,
          coaches: [],
          status: "draft",
        }),
      }),
      deps,
    );
    expect(dupRes.status).toBe(409);

    // Draft train must NOT appear publicly
    const pubDraft = await handleGetPublicConfig(new Request(`${TEST_BASE}/api/public/config`), {
      db,
    });
    const pubDraftBody = (await pubDraft.json()) as { adsEnabled: boolean; trains: unknown[] };
    expect(pubDraftBody.adsEnabled).toBe(false);
    expect(pubDraftBody.trains).toHaveLength(0);

    // Publish train -> appears publicly
    const pubRes = await handleUpdateAdminTrain(
      new Request(`${TEST_BASE}/api/admin/trains/${createdBody.train.id}`, {
        method: "PATCH",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "published" }),
      }),
      createdBody.train.id,
      deps,
    );
    expect(pubRes.status).toBe(200);

    const pubLive = await handleGetPublicConfig(new Request(`${TEST_BASE}/api/public/config`), {
      db,
    });
    const pubLiveBody = (await pubLive.json()) as {
      adsEnabled: boolean;
      trains: Array<{ number: string }>;
    };
    expect(pubLiveBody.adsEnabled).toBe(false);
    expect(pubLiveBody.trains.map((t) => t.number)).toEqual(["02635"]);

    // Delete train
    const delRes = await handleDeleteAdminTrain(
      new Request(`${TEST_BASE}/api/admin/trains/${createdBody.train.id}`, {
        method: "DELETE",
        headers: { Origin: TEST_BASE },
      }),
      createdBody.train.id,
      deps,
    );
    expect(delRes.status).toBe(200);
    const listRes = await handleListAdminTrains(new Request(`${TEST_BASE}/api/admin/trains`), deps);
    const listBody = (await listRes.json()) as { trains: unknown[] };
    expect(listBody.trains).toHaveLength(0);
  });

  it("defaults ads to disabled, rejects javascript: URLs, and never exposes ads publicly", async () => {
    const db = makeInMemoryDb();
    const deps = makeDeps(db);

    const parsedDefault = adInputSchema.parse({ title: "Future Banner", format: "banner" });
    expect(parsedDefault.enabled).toBe(false);

    const badUrl = adInputSchema.safeParse({
      title: "Bad Ad",
      format: "banner",
      clickUrl: "javascript:alert(1)",
    });
    expect(badUrl.success).toBe(false);

    const adRes = await handleCreateAdminAd(
      new Request(`${TEST_BASE}/api/admin/ads`, {
        method: "POST",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Future Promo", format: "scrolling", contentText: "Demo" }),
      }),
      deps,
    );
    expect(adRes.status).toBe(201);

    const pubRes = await handleGetPublicConfig(new Request(`${TEST_BASE}/api/public/config`), {
      db,
    });
    const pubText = await pubRes.text();
    expect(pubText).not.toContain("Future Promo");
    expect(JSON.parse(pubText).adsEnabled).toBe(false);
  });

  it("rejects advertisement and notice schedules whose end precedes their start", async () => {
    const startsAt = "2027-01-02T12:00:00.000Z";
    const endsAt = "2027-01-01T12:00:00.000Z";

    expect(
      adInputSchema.safeParse({
        title: "Scheduled banner",
        format: "banner",
        startsAt,
        endsAt,
      }).success,
    ).toBe(false);
    expect(adPatchSchema.safeParse({ startsAt, endsAt }).success).toBe(false);
    expect(
      announcementInputSchema.safeParse({
        title: "Scheduled notice",
        content: "This notice has an invalid date range.",
        startsAt,
        endsAt,
      }).success,
    ).toBe(false);
    expect(announcementPatchSchema.safeParse({ startsAt, endsAt }).success).toBe(false);

    expect(isValidScheduleRange(startsAt, endsAt)).toBe(false);
    expect(isValidScheduleRange(startsAt, null)).toBe(true);
    expect(isValidScheduleRange(startsAt, startsAt)).toBe(false);
    expect(isValidScheduleRange(endsAt, startsAt)).toBe(true);

    const deps = makeDeps(makeInMemoryDb());
    const invalidAdResponse = await handleCreateAdminAd(
      new Request(`${TEST_BASE}/api/admin/ads`, {
        method: "POST",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Invalid schedule", format: "banner", startsAt, endsAt }),
      }),
      deps,
    );
    expect(invalidAdResponse.status).toBe(400);

    const invalidNoticeResponse = await handleCreateAdminAnnouncement(
      new Request(`${TEST_BASE}/api/admin/announcements`, {
        method: "POST",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Invalid schedule",
          content: "This notice has an invalid date range.",
          startsAt,
          endsAt,
        }),
      }),
      deps,
    );
    expect(invalidNoticeResponse.status).toBe(400);
  });

  it("updates settings and validates announcement scheduling", async () => {
    const db = makeInMemoryDb();
    const deps = makeDeps(db);

    const res = await handleUpdateAdminSettings(
      new Request(`${TEST_BASE}/api/admin/settings`, {
        method: "PUT",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteName: "RailKural",
          websiteTagline: "The Voice of Every Station",
          maintenanceMode: true,
          publicWebsiteNotice: "Scheduled update",
          defaultDisplayMode: "2d",
          publicWebsiteStatus: "maintenance",
          features: { ...DEFAULT_FEATURE_FLAGS, station3dEnabled: false },
          expectedVersion: 1,
        }),
      }),
      deps,
    );
    expect(res.status).toBe(200);

    const staleRes = await handleUpdateAdminSettings(
      new Request(`${TEST_BASE}/api/admin/settings`, {
        method: "PUT",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteName: "Stale RailKural",
          websiteTagline: "The Voice of Every Station",
          maintenanceMode: false,
          publicWebsiteNotice: "",
          defaultDisplayMode: "3d",
          publicWebsiteStatus: "operational",
          features: { ...DEFAULT_FEATURE_FLAGS },
          expectedVersion: 1,
        }),
      }),
      deps,
    );
    expect(staleRes.status).toBe(409);
    expect((await staleRes.json()).code).toBe("CONFLICT");

    const noticeRes = await handleCreateAdminAnnouncement(
      new Request(`${TEST_BASE}/api/admin/announcements`, {
        method: "POST",
        headers: { Origin: TEST_BASE, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Window Maintenance",
          content: "Brief maintenance window tonight.",
          noticeType: "maintenance",
          published: true,
          dismissible: true,
        }),
      }),
      deps,
    );
    expect(noticeRes.status).toBe(201);

    const now = Date.parse("2026-06-01T12:00:00.000Z");
    expect(
      isAnnouncementActiveAt(
        { startsAt: "2026-06-01T00:00:00.000Z", endsAt: "2026-06-02T00:00:00.000Z" },
        now,
      ),
    ).toBe(true);
    expect(
      isAnnouncementActiveAt({ startsAt: "2026-06-03T00:00:00.000Z", endsAt: null }, now),
    ).toBe(false);
    expect(
      isAnnouncementActiveAt({ startsAt: null, endsAt: "2026-06-01T12:00:00.000Z" }, now),
    ).toBe(false);
  });

  it("returns graceful unconfigured fallback from getPublicConfig when DATABASE_URL is absent", async () => {
    const prev = process.env["DATABASE_URL"];
    delete process.env["DATABASE_URL"];
    try {
      const cfg = await getPublicConfig();
      expect(cfg.configured).toBe(false);
      expect(cfg.adsEnabled).toBe(false);
      expect(cfg.trains).toEqual([]);
      expect(cfg.announcements).toEqual([]);
    } finally {
      if (prev !== undefined) process.env["DATABASE_URL"] = prev;
    }
  });
});

import { Router, type Request as ExpressRequest, type Response as ExpressResponse } from "express";
import { Readable } from "node:stream";
import type { WebRequest } from "../lib/http-response";
import { getInboundRequestOrigin, withRequestContext } from "../lib/request-context";
import * as analyticsLog from "../ported/app/api/analytics/log/route";
import * as apiSignout from "../ported/app/api/auth/signout/route";
import * as dataDeletion from "../ported/app/api/auth/data-deletion/route";
import * as metaStart from "../ported/app/api/auth/meta/route";
import * as metaCallback from "../ported/app/api/auth/meta/callback/route";
import * as tiktokStart from "../ported/app/api/auth/tiktok/route";
import * as tiktokCallback from "../ported/app/api/auth/tiktok/callback/route";
import * as brainChat from "../ported/app/api/brain/chat/route";
import * as brainMemory from "../ported/app/api/brain/memory/route";
import * as brainCopywriter from "../ported/app/api/brain/copywriter/route";
import * as brainSuggest from "../ported/app/api/brain/suggest/route";
import * as brainMapIntent from "../ported/app/api/brain/map-intent/route";
import * as postMortem from "../ported/app/api/campaigns/post-mortem/route";
import * as markWinner from "../ported/app/api/campaigns/mark-winner/route";
import * as campaignsLedger from "../ported/app/api/campaigns/ledger/route";
import * as campaignsPrograms from "../ported/app/api/campaigns/programs/route";
import * as campaignsOrchestrate from "../ported/app/api/campaigns/orchestrate/route";
import * as campaignDayGenerate from "../ported/app/api/campaign-days/id/generate/route";
import * as campaignDayArm from "../ported/app/api/campaign-days/id/arm/route";
import * as dispatch from "../ported/app/api/cron/dispatch/route";
import * as cronTriggers from "../ported/app/api/cron/triggers/route";
import * as dispatchScheduled from "../ported/app/api/cron/dispatch-scheduled/route";
import * as syncMetrics from "../ported/app/api/cron/sync-metrics/route";
import * as refreshTiktokTokens from "../ported/app/api/cron/refresh-tiktok-tokens/route";
import * as cronPullArrivals from "../ported/app/api/cron/pull-arrivals/route";
import * as cronDirector from "../ported/app/api/cron/director/route";
import * as cronFudiSync from "../ported/app/api/cron/fudi-sync/route";
import * as directorPause from "../ported/app/api/director/pause/route";
import * as directorRun from "../ported/app/api/director/run/route";
import * as directorDrafts from "../ported/app/api/director/drafts/route";
import * as socialCollabs from "../ported/app/api/social/collabs/route";
import * as directorDraftById from "../ported/app/api/director/drafts/id/route";
import * as directorDraftRevise from "../ported/app/api/director/drafts/id/revise/route";
import * as directorThemes from "../ported/app/api/director/themes/route";
import * as reelsRender from "../ported/app/api/reels/render/route";
import * as directorBrief from "../ported/app/api/director/brief/route";
import * as makeSuggest from "../ported/app/api/make/suggest/route";
import * as scrape from "../ported/app/api/entities/scrape/route";
import * as generatePack from "../ported/app/api/generate/pack/route";
import * as generateCampaign from "../ported/app/api/generate/campaign/route";
import * as imageProxy from "../ported/app/api/media/image-proxy/route";
import * as inspect from "../ported/app/api/media/inspect/route";
import * as removeBackground from "../ported/app/api/media/remove-bg/route";
import * as uploadCutout from "../ported/app/api/media/upload-cutout/route";
import * as uploadLogo from "../ported/app/api/media/upload-logo/route";
import * as publish from "../ported/app/api/social/publish/route";
import * as verifySocial from "../ported/app/api/social/verify/route";
import * as tiktokCreatorInfo from "../ported/app/api/social/tiktok/creator-info/route";
import * as pullArrivals from "../ported/app/api/sync/pull-new-arrivals/route";
import * as syncWebsite from "../ported/app/api/sync/website/route";
import * as fudiFeed from "../ported/app/api/intake/fudi-feed/route";
import * as mobileDrop from "../ported/app/api/intake/mobile-drop/route";
import * as enhanceCaption from "../ported/app/api/inventory/enhance-caption/route";
import * as fieldAssist from "../ported/app/api/ai/field-assist/route";
import * as metaSentimentWebhook from "../ported/app/api/webhooks/meta-sentiment/route";
import * as carouselSuggest from "../ported/app/api/ai/carousel-suggest/route";
import * as announcementDesign from "../ported/app/api/ai/announcement-design/route";
import * as instagramFeed from "../ported/app/api/public/instagram-feed/route";
import * as templateStarters from "../ported/app/api/templates/starters/route";
import * as templateFork from "../ported/app/api/templates/fork/route";
import * as templateInstances from "../ported/app/api/templates/instances/route";
import * as templateInstanceById from "../ported/app/api/templates/instances/id/route";
import * as templateInstanceVersions from "../ported/app/api/templates/instances/id/versions/route";
import * as templateInstanceDuplicate from "../ported/app/api/templates/instances/id/duplicate/route";
import * as templateRecipes from "../ported/app/api/templates/recipes/route";
import * as wlsDailyStoryEnsure from "../ported/app/api/templates/wls-daily-story/ensure/route";
import * as wlsDailyStoryEligible from "../ported/app/api/templates/wls-daily-story/eligible/route";
import * as wlsDailyStorySaveDraft from "../ported/app/api/templates/wls-daily-story/save-draft/route";
import * as wlsDailyStoryState from "../ported/app/api/templates/wls-daily-story/story-state/route";
import * as websiteAnnouncement from "../ported/app/api/website/announcement/route";
import * as websiteOpeningHours from "../ported/app/api/website/opening-hours/route";
import * as wlsDailyStoryStudioSeed from "../ported/app/api/templates/wls-daily-story/studio-seed/route";
import * as templateStudioHandoff from "../ported/app/api/templates/studio-handoff/route";
import * as authCallback from "../ported/app/auth/callback/route";
import * as authConfirm from "../ported/app/auth/confirm/route";
import * as shortLink from "../ported/app/r/[slug]/route";

type WebHandler = (request: globalThis.Request, ...args: any[]) => Promise<globalThis.Response>;
const router = Router();

function webHandler(handler: WebHandler, bodyExpected = true) {
  return async (req: ExpressRequest, res: ExpressResponse): Promise<void> => {
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      let body: RequestInit["body"];
      if (bodyExpected && !["GET", "HEAD"].includes(req.method)) {
        if (Buffer.isBuffer(req.body)) {
          body = req.body.toString("utf8");
          if (!headers.has("content-type")) headers.set("content-type", "application/json");
        } else if (
          req.body !== undefined &&
          req.body !== null &&
          !(typeof req.body === "object" && Object.keys(req.body).length === 0)
        ) {
          body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
          if (!headers.has("content-type")) headers.set("content-type", "application/json");
        } else if (headers.get("content-type")?.includes("multipart/form-data")) {
          body = req as unknown as RequestInit["body"];
        } else {
          body = undefined;
        }
      }
      const init: RequestInit & { duplex?: "half" } = {
        method: req.method,
        headers,
        ...(body === undefined ? {} : { body }),
        ...(body !== undefined && headers.get("content-type")?.includes("multipart/form-data")
          ? { duplex: "half" as const }
          : {}),
      };
      const origin = getInboundRequestOrigin(req);
      const webRequest = new Request(
        `${origin}${req.originalUrl}`,
        init,
      ) as WebRequest;
      Object.defineProperty(webRequest, "cookies", {
        value: {
          getAll() {
            return (req.headers.cookie ?? "").split(";").flatMap((part) => {
              const index = part.indexOf("=");
              return index < 0 ? [] : [{
                name: part.slice(0, index).trim(),
                value: decodeURIComponent(part.slice(index + 1).trim()),
              }];
            });
          },
        },
      });
      Object.defineProperty(webRequest, "nextUrl", {
        value: new URL(webRequest.url),
      });
      await withRequestContext(req, res, async () => {
        const response = await handler(webRequest, { params: Promise.resolve(req.params) });
        res.status(response.status);
        response.headers.forEach((value, key) => {
          if (key.toLowerCase() !== "set-cookie") res.setHeader(key, value);
        });
        const getSetCookie = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
        for (const cookie of getSetCookie?.call(response.headers) ?? []) res.append("Set-Cookie", cookie);
        if (!response.body) {
          res.end();
          return;
        }
        const contentType = response.headers.get("content-type") ?? "";
        const isStreaming =
          contentType.includes("text/event-stream") ||
          response.headers.has("x-vercel-ai-ui-message-stream");
        if (isStreaming) {
          for (const hopByHop of ["content-length", "transfer-encoding"]) {
            res.removeHeader(hopByHop);
          }
          Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
          return;
        }
        res.send(Buffer.from(await response.arrayBuffer()));
      });
    } catch (error) {
      req.log.error({ err: error }, "Imported route failed");
      res.status(500).json({ error: error instanceof Error ? error.message : "Request failed." });
    }
  };
}

const method = (mod: Record<string, unknown>, verb: string) =>
  mod[verb] as WebHandler;

router.post("/api/analytics/log", webHandler(method(analyticsLog, "POST")));
router.post("/api/auth/signout", webHandler(method(apiSignout, "POST")));
router.get("/api/auth/data-deletion", webHandler(method(dataDeletion, "GET"), false));
router.post("/api/auth/data-deletion", webHandler(method(dataDeletion, "POST")));
router.get("/api/auth/meta", webHandler(method(metaStart, "GET"), false));
router.get("/api/auth/meta/callback", webHandler(method(metaCallback, "GET"), false));
router.get("/api/auth/tiktok", webHandler(method(tiktokStart, "GET"), false));
router.get("/api/auth/tiktok/callback", webHandler(method(tiktokCallback, "GET"), false));
router.post("/api/brain/chat", webHandler(method(brainChat, "POST")));
router.post("/api/brain/memory", webHandler(method(brainMemory, "POST")));
router.post("/api/brain/copywriter", webHandler(method(brainCopywriter, "POST")));
router.post("/api/brain/suggest", webHandler(method(brainSuggest, "POST")));
router.post("/api/brain/map-intent", webHandler(method(brainMapIntent, "POST")));
router.post("/api/campaigns/post-mortem", webHandler(method(postMortem, "POST")));
router.post("/api/campaigns/mark-winner", webHandler(method(markWinner, "POST")));
router.get("/api/campaigns/ledger", webHandler(method(campaignsLedger, "GET"), false));
router.get("/api/campaigns/programs", webHandler(method(campaignsPrograms, "GET"), false));
router.post("/api/campaigns/orchestrate", webHandler(method(campaignsOrchestrate, "POST")));
router.post(
  "/api/campaign-days/:id/generate",
  webHandler(method(campaignDayGenerate, "POST")),
);
router.post("/api/campaign-days/:id/arm", webHandler(method(campaignDayArm, "POST")));
router.get("/api/cron/dispatch", webHandler(method(dispatch, "GET"), false));
router.post("/api/cron/dispatch", webHandler(method(dispatch, "POST")));
router.get("/api/cron/dispatch-scheduled", webHandler(method(dispatchScheduled, "GET"), false));
router.post("/api/cron/dispatch-scheduled", webHandler(method(dispatchScheduled, "POST")));
router.get("/api/cron/sync-metrics", webHandler(method(syncMetrics, "GET"), false));
router.post("/api/cron/sync-metrics", webHandler(method(syncMetrics, "POST")));
router.get("/api/cron/refresh-tiktok-tokens", webHandler(method(refreshTiktokTokens, "GET"), false));
router.post("/api/cron/refresh-tiktok-tokens", webHandler(method(refreshTiktokTokens, "POST")));
router.get("/api/cron/triggers", webHandler(method(cronTriggers, "GET"), false));
router.post("/api/cron/triggers", webHandler(method(cronTriggers, "POST")));
router.get("/api/cron/pull-arrivals", webHandler(method(cronPullArrivals, "GET"), false));
router.post("/api/cron/pull-arrivals", webHandler(method(cronPullArrivals, "POST")));
router.get("/api/cron/director", webHandler(method(cronDirector, "GET"), false));
router.post("/api/cron/director", webHandler(method(cronDirector, "POST")));
router.get("/api/cron/fudi-sync", webHandler(method(cronFudiSync, "GET"), false));
router.post("/api/cron/fudi-sync", webHandler(method(cronFudiSync, "POST")));
router.get("/api/director/pause", webHandler(method(directorPause, "GET"), false));
router.post("/api/director/pause", webHandler(method(directorPause, "POST")));
router.post("/api/director/run", webHandler(method(directorRun, "POST")));
router.get("/api/director/drafts", webHandler(method(directorDrafts, "GET"), false));
router.patch("/api/director/drafts/:id", webHandler(method(directorDraftById, "PATCH")));
router.post("/api/director/drafts/:id/revise", webHandler(method(directorDraftRevise, "POST")));
router.get("/api/director/themes", webHandler(method(directorThemes, "GET"), false));
router.put("/api/director/themes", webHandler(method(directorThemes, "PUT")));
router.post("/api/reels/render", webHandler(method(reelsRender, "POST")));
router.get("/api/director/brief", webHandler(method(directorBrief, "GET"), false));
router.post("/api/make/suggest", webHandler(method(makeSuggest, "POST")));
router.post("/api/entities/scrape", webHandler(method(scrape, "POST")));
router.post("/api/generate/pack", webHandler(method(generatePack, "POST")));
router.post("/api/generate/campaign", webHandler(method(generateCampaign, "POST")));
router.get("/api/media/image-proxy", webHandler(method(imageProxy, "GET"), false));
router.post("/api/media/inspect", webHandler(method(inspect, "POST")));
router.post("/api/media/remove-bg", webHandler(method(removeBackground, "POST")));
router.post("/api/media/upload-cutout", webHandler(method(uploadCutout, "POST")));
router.post("/api/media/upload-logo", webHandler(method(uploadLogo, "POST")));
router.post("/api/social/publish", webHandler(method(publish, "POST")));
router.get("/api/social/collabs", webHandler(method(socialCollabs, "GET"), false));
router.post("/api/social/collabs", webHandler(method(socialCollabs, "POST")));
router.get("/api/social/verify", webHandler(method(verifySocial, "GET"), false));
router.get("/api/social/tiktok/creator-info", webHandler(method(tiktokCreatorInfo, "GET"), false));
router.post("/api/sync/pull-new-arrivals", webHandler(method(pullArrivals, "POST")));
router.post("/api/sync/website", webHandler(method(syncWebsite, "POST")));
router.post("/api/intake/fudi-feed", webHandler(method(fudiFeed, "POST")));
router.post("/api/intake/mobile-drop", webHandler(method(mobileDrop, "POST")));
router.get("/api/webhooks/meta-sentiment", webHandler(method(metaSentimentWebhook, "GET"), false));
router.post("/api/webhooks/meta-sentiment", webHandler(method(metaSentimentWebhook, "POST")));
router.post("/api/inventory/enhance-caption", webHandler(method(enhanceCaption, "POST")));
router.post("/api/ai/field-assist", webHandler(method(fieldAssist, "POST")));
router.post("/api/ai/carousel-suggest", webHandler(method(carouselSuggest, "POST")));
router.post("/api/ai/announcement-design", webHandler(method(announcementDesign, "POST")));
router.get("/api/public/instagram-feed", webHandler(method(instagramFeed, "GET"), false));
router.get("/api/templates/starters", webHandler(method(templateStarters, "GET"), false));
router.post("/api/templates/fork", webHandler(method(templateFork, "POST")));
router.get("/api/templates/instances", webHandler(method(templateInstances, "GET"), false));
router.post("/api/templates/instances", webHandler(method(templateInstances, "POST")));
router.get("/api/templates/instances/:id", webHandler(method(templateInstanceById, "GET"), false));
router.patch("/api/templates/instances/:id", webHandler(method(templateInstanceById, "PATCH")));
router.get(
  "/api/templates/instances/:id/versions",
  webHandler(method(templateInstanceVersions, "GET"), false),
);
router.post(
  "/api/templates/instances/:id/duplicate",
  webHandler(method(templateInstanceDuplicate, "POST")),
);
router.get("/api/templates/recipes", webHandler(method(templateRecipes, "GET"), false));
router.post("/api/templates/recipes", webHandler(method(templateRecipes, "POST")));
router.post(
  "/api/templates/wls-daily-story/ensure",
  webHandler(method(wlsDailyStoryEnsure, "POST")),
);
router.get(
  "/api/templates/wls-daily-story/eligible",
  webHandler(method(wlsDailyStoryEligible, "GET"), false),
);
router.post(
  "/api/templates/wls-daily-story/save-draft",
  webHandler(method(wlsDailyStorySaveDraft, "POST")),
);
router.post(
  "/api/website/announcement",
  webHandler(method(websiteAnnouncement, "POST")),
);
router.get(
  "/api/website/opening-hours",
  webHandler(method(websiteOpeningHours, "GET"), false),
);
router.post(
  "/api/templates/wls-daily-story/story-state",
  webHandler(method(wlsDailyStoryState, "POST")),
);
router.post(
  "/api/templates/wls-daily-story/studio-seed",
  webHandler(method(wlsDailyStoryStudioSeed, "POST")),
);
router.post(
  "/api/templates/studio-handoff",
  webHandler(method(templateStudioHandoff, "POST")),
);
router.get("/auth/callback", webHandler(method(authCallback, "GET"), false));
router.get("/auth/confirm", webHandler(method(authConfirm, "GET"), false));
router.get("/r/:slug", webHandler(method(shortLink, "GET"), false));
router.get("/api/auth/callback", webHandler(method(authCallback, "GET"), false));
router.get("/api/auth/confirm", webHandler(method(authConfirm, "GET"), false));
router.get("/api/r/:slug", webHandler(method(shortLink, "GET"), false));

export default router;
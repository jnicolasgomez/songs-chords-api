import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { assertAdmin, getUid } from "../middleware/authz.ts";
import { writeLimiter } from "../middleware/rateLimit.ts";
import { requireAuth } from "../middleware/session.ts";
import { validate } from "../middleware/validate.ts";
import { success } from "../network/response.ts";
import emailService from "./index.ts";
import { CreateCampaignSchema, TestCampaignSchema } from "./types.ts";

const router = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, (err?: unknown) => {
    if (err) return next(err);
    try {
      assertAdmin(req);
      next();
    } catch (adminErr) {
      next(adminErr);
    }
  });
}

/**
 * @swagger
 * /api/admin/campaigns:
 *   get:
 *     summary: List email campaigns (admin only)
 *     tags: [Admin Email]
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: List of campaigns
 *       403:
 *         description: Caller is not an admin
 */
router.get(
  "/admin/campaigns",
  requireAdmin,
  (_req: Request, res: Response, next: NextFunction) => {
    emailService
      .listCampaigns()
      .then((items) => success(_req, res, items, 200))
      .catch(next);
  },
);

/**
 * @swagger
 * /api/admin/campaigns/{id}:
 *   get:
 *     summary: Get a single email campaign and its delivery counts (admin only)
 *     tags: [Admin Email]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Campaign found
 *       404:
 *         description: Campaign not found
 */
router.get(
  "/admin/campaigns/:id",
  requireAdmin,
  (req: Request, res: Response, next: NextFunction) => {
    emailService
      .getCampaign(req.params.id)
      .then((item) => success(req, res, item, 200))
      .catch(next);
  },
);

/**
 * @swagger
 * /api/admin/campaigns:
 *   post:
 *     summary: Create a draft email campaign (admin only)
 *     tags: [Admin Email]
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       201:
 *         description: Draft campaign created
 */
router.post(
  "/admin/campaigns",
  requireAdmin,
  writeLimiter,
  validate(CreateCampaignSchema),
  (req: Request, res: Response, next: NextFunction) => {
    emailService
      .createCampaign(req.body, getUid(req))
      .then((campaign) => success(req, res, campaign, 201))
      .catch(next);
  },
);

/**
 * @swagger
 * /api/admin/campaigns/{id}/preview:
 *   post:
 *     summary: Render localized previews and count eligible recipients (admin only)
 *     tags: [Admin Email]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Preview rendered and audience counted
 */
router.post(
  "/admin/campaigns/:id/preview",
  requireAdmin,
  (req: Request, res: Response, next: NextFunction) => {
    emailService
      .previewCampaign(req.params.id)
      .then((preview) => success(req, res, preview, 200))
      .catch(next);
  },
);

/**
 * @swagger
 * /api/admin/campaigns/{id}/test:
 *   post:
 *     summary: Send a [TEST] copy of the campaign to the admin (admin only)
 *     tags: [Admin Email]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Test email sent
 */
router.post(
  "/admin/campaigns/:id/test",
  requireAdmin,
  writeLimiter,
  validate(TestCampaignSchema),
  (req: Request, res: Response, next: NextFunction) => {
    emailService
      .sendTestCampaign(req.params.id, getUid(req), req.body ?? {})
      .then((result) => success(req, res, result, 200))
      .catch(next);
  },
);

/**
 * @swagger
 * /api/admin/campaigns/{id}/send:
 *   post:
 *     summary: Start or resume sending an email campaign (admin only)
 *     description: By default launches sending in the background (202). Pass `?wait=true` to await completion in-request.
 *     tags: [Admin Email]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: wait
 *         required: false
 *         schema:
 *           type: boolean
 *     responses:
 *       200:
 *         description: Campaign completed (when wait=true)
 *       202:
 *         description: Campaign accepted for background sending
 */
router.post(
  "/admin/campaigns/:id/send",
  requireAdmin,
  writeLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const wait = req.query.wait === "true";
      if (wait) {
        const completed = await emailService.sendCampaign(req.params.id);
        success(req, res, completed, 200);
        return;
      }

      const existing = await emailService.getCampaign(req.params.id);
      if (existing.status === "sent") {
        success(req, res, existing, 200);
        return;
      }

      void emailService.sendCampaign(req.params.id).catch(() => {
        // Errors are already logged and recorded on the campaign by emailService.
      });

      success(req, res, { id: existing.id, status: "sending" }, 202);
    } catch (err) {
      next(err);
    }
  },
);

export default router;

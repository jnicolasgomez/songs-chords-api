import express, { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { writeLimiter } from "../middleware/rateLimit.ts";
import { validate } from "../middleware/validate.ts";
import { success } from "../network/response.ts";
import emailService from "./index.ts";
import { TokenPreferencesUpdateSchema } from "./types.ts";

const router = Router();

/**
 * @swagger
 * /api/email/unsubscribe:
 *   get:
 *     summary: Unsubscribe via signed email link and redirect to preferences page
 *     tags: [Email]
 *     parameters:
 *       - in: query
 *         name: token
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       302:
 *         description: Redirects to frontend email preferences page
 *       400:
 *         description: Invalid or expired token
 */
router.get(
  "/email/unsubscribe",
  async (req: Request, res: Response, next: NextFunction) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (!token) {
      return next(Object.assign(new Error("token is required"), { status: 400 }));
    }
    try {
      const result = await emailService.unsubscribeWithToken(token);
      const redirectUrl = `${emailService.appBaseUrl}/email-preferences?status=unsubscribed&category=${encodeURIComponent(
        result.category,
      )}&token=${encodeURIComponent(token)}`;
      res.redirect(302, redirectUrl);
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @swagger
 * /api/email/unsubscribe:
 *   post:
 *     summary: RFC 8058 one-click unsubscribe endpoint
 *     tags: [Email]
 *     parameters:
 *       - in: query
 *         name: token
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Unsubscribed
 *       400:
 *         description: Invalid or expired token
 */
router.post(
  "/email/unsubscribe",
  express.urlencoded({ extended: false }),
  async (req: Request, res: Response, next: NextFunction) => {
    const token =
      typeof req.query.token === "string"
        ? req.query.token
        : typeof req.body?.token === "string"
          ? req.body.token
          : "";
    if (!token) {
      return next(Object.assign(new Error("token is required"), { status: 400 }));
    }
    try {
      const result = await emailService.unsubscribeWithToken(token);
      success(req, res, { unsubscribed: true, category: result.category }, 200);
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @swagger
 * /api/email/preferences:
 *   get:
 *     summary: Read email notification preferences using a signed email token
 *     tags: [Email]
 *     parameters:
 *       - in: query
 *         name: token
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Current notification preferences
 *       400:
 *         description: Invalid or expired token
 */
router.get(
  "/email/preferences",
  async (req: Request, res: Response, next: NextFunction) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (!token) {
      return next(Object.assign(new Error("token is required"), { status: 400 }));
    }
    try {
      const prefs = await emailService.getPreferencesByToken(token);
      success(
        req,
        res,
        { locale: prefs.locale, notifications: prefs.notifications },
        200,
      );
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @swagger
 * /api/email/preferences:
 *   put:
 *     summary: Update email notification preferences using a signed email token
 *     tags: [Email]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token:
 *                 type: string
 *               product_updates:
 *                 type: boolean
 *               activity:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Updated notification preferences
 *       400:
 *         description: Invalid or expired token
 */
router.put(
  "/email/preferences",
  writeLimiter,
  validate(TokenPreferencesUpdateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const updated = await emailService.updatePreferencesByToken(req.body.token, {
        product_updates: req.body.product_updates,
        activity: req.body.activity,
      });
      success(req, res, { notifications: updated.notifications }, 200);
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @swagger
 * /api/email/webhooks/resend:
 *   post:
 *     summary: Resend webhook receiver for hard bounces and spam complaints
 *     tags: [Email]
 *     responses:
 *       200:
 *         description: Webhook processed
 *       401:
 *         description: Invalid webhook signature
 */
router.post(
  "/email/webhooks/resend",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawBody =
        typeof (req as any).rawBody === "string"
          ? (req as any).rawBody
          : JSON.stringify(req.body ?? {});
      const result = await emailService.handleResendWebhook(rawBody, {
        svixId: req.get("svix-id"),
        svixTimestamp: req.get("svix-timestamp"),
        svixSignature: req.get("svix-signature"),
      });
      success(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  },
);

export default router;

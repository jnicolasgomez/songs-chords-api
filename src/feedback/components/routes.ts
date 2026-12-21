import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { getAuth } from "firebase-admin/auth";
import { requireAuth } from "../../middleware/session.ts";
import { getUid } from "../../middleware/authz.ts";
import { writeLimiter } from "../../middleware/rateLimit.ts";
import { validate } from "../../middleware/validate.ts";
import { success } from "../../network/response.ts";
import { FeedbackRequestSchema } from "../types/types.ts";
import controller from "./index.ts";

/**
 * @swagger
 * tags:
 *   name: Feedback
 *   description: In-app user feedback (ratings, suggestions, bug reports)
 */

const router = Router();

/**
 * @swagger
 * /api/feedback:
 *   post:
 *     summary: Submit app feedback
 *     description: Stores a rating and/or message from the authenticated user. Either `rating` or `message` is required.
 *     tags: [Feedback]
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               rating:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 5
 *               category:
 *                 type: string
 *                 enum: [suggestion, bug, feature, other]
 *               message:
 *                 type: string
 *                 maxLength: 2000
 *               source:
 *                 type: string
 *                 enum: [button, prompt]
 *               appVersion:
 *                 type: string
 *               route:
 *                 type: string
 *               locale:
 *                 type: string
 *     responses:
 *       201:
 *         description: Feedback stored
 *       400:
 *         description: Invalid payload
 *       403:
 *         description: Invalid or missing JWT
 */
router.post(
  "/feedback",
  requireAuth,
  writeLimiter,
  validate(FeedbackRequestSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = getUid(req);
      // Email is a convenience for following up; feedback still saves without it.
      const email = await getAuth()
        .getUser(userId)
        .then((u) => u.email)
        .catch(() => undefined);
      const result = await controller.submit(req.body, {
        userId,
        email,
        userAgent: req.get("user-agent"),
      });
      success(req, res, result, 201);
    } catch (err) {
      next(err);
    }
  },
);

export default router;

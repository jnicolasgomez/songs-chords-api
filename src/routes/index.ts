import { Router } from "express";
import songsRoutes from "../songs/components/routes.ts";
import setlistsRoutes from "../setlists/components/routes.ts";
import artistsRoutes from "../artists/components/routes.ts";
import bandsRoutes from "../bands/components/routes.ts";
import aiRoutes from "../ai/components/routes.ts";
import usersRoutes from "../users/components/routes.ts";
import feedbackRoutes from "../feedback/components/routes.ts";
import healthRoutes from "../health/routes.ts";

const router: Router = Router();

router.use(healthRoutes);
router.use(songsRoutes);
router.use(setlistsRoutes);
router.use(artistsRoutes);
router.use(bandsRoutes);
router.use(aiRoutes);
router.use(usersRoutes);
router.use(feedbackRoutes);

export default router;
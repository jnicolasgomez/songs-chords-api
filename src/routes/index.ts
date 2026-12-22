import { Router } from "express";
import songsRoutes from "../songs/components/routes.ts";
import setlistsRoutes from "../setlists/components/routes.ts";
import artistsRoutes from "../artists/components/routes.ts";
import bandsRoutes from "../bands/components/routes.ts";
import aiRoutes from "../ai/components/routes.ts";
import usersRoutes from "../users/components/routes.ts";
import healthRoutes from "../health/routes.ts";
import emailRoutes from "../email/routes.ts";
import emailAdminRoutes from "../email/adminRoutes.ts";

const router: Router = Router();

router.use(healthRoutes);
router.use(songsRoutes);
router.use(setlistsRoutes);
router.use(artistsRoutes);
router.use(bandsRoutes);
router.use(aiRoutes);
router.use(usersRoutes);
router.use(emailRoutes);
router.use(emailAdminRoutes);

export default router;
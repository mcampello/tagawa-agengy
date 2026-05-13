import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import clientsRouter from "./clients";
import productsRouter from "./products";
import objectivesRouter from "./objectives";
import vehiclesRouter from "./vehicles";
import campaignsRouter from "./campaigns";
import importsRouter from "./imports";
import weeksRouter from "./weeks";
import performanceRouter from "./performance";
import insightsRouter from "./insights";
import overviewRouter from "./overview";
import syncRouter from "./sync";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(clientsRouter);
router.use(productsRouter);
router.use(objectivesRouter);
router.use(vehiclesRouter);
router.use(campaignsRouter);
router.use(importsRouter);
router.use(weeksRouter);
router.use(performanceRouter);
router.use(insightsRouter);
router.use(overviewRouter);
router.use(syncRouter);

export default router;

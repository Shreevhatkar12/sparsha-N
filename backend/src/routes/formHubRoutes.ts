import { Router } from "express";
import { requireAuth } from "../lib/auth.js";
import {
  addGoogleCtl,
  deleteCtl,
  rejectDeleteCtl,
  requestDeleteCtl,
  googleInfoCtl,
  assignCtl,
  detailCtl,
  exportCtl,
  listFormsCtl,
  syncCtl,
  tableCtl,
  updateCtl,
} from "../controllers/formHubController.js";

const formHubRoutes = Router();
formHubRoutes.use(requireAuth);

formHubRoutes.get("/forms", listFormsCtl);
formHubRoutes.get("/forms/:formId/table", tableCtl);
formHubRoutes.post("/forms/:formId/export", exportCtl);
formHubRoutes.get("/submissions/:sid", detailCtl);
formHubRoutes.patch("/submissions/:sid", updateCtl);
formHubRoutes.patch("/submissions/:sid/animator", assignCtl);
formHubRoutes.post("/submissions/:sid/delete-request", requestDeleteCtl);
formHubRoutes.post("/submissions/:sid/delete-reject", rejectDeleteCtl);
formHubRoutes.delete("/submissions/:sid", deleteCtl);
formHubRoutes.post("/sync", syncCtl);
formHubRoutes.post("/google", addGoogleCtl);
formHubRoutes.get("/google/info", googleInfoCtl);

export default formHubRoutes;

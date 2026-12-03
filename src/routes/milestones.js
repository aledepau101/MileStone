"use strict";

const express = require("express");
const { isValidDateKey } = require("../../js/planner-logic");
const requireAuth = require("../middleware/requireAuth");

const getUserId = (req) => req.user.id;

function getMilestoneInput(body) {
  const source = body && typeof body === "object" && !Array.isArray(body)
    ? body
    : {};
  const name = typeof source.name === "string" ? source.name.trim() : "";
  const targetDate = source.targetDate;
  const errors = {};

  if (!name) {
    errors.name = "Milestone name is required.";
  } else if (Array.from(name).length > 200) {
    errors.name = "Milestone name must be 200 characters or fewer.";
  }

  if (!isValidDateKey(targetDate)) {
    errors.targetDate = "Enter a valid target date.";
  }

  return { name, targetDate, errors };
}

const toClientMilestone = (milestone) => ({
  id: milestone.id,
  name: milestone.name,
  targetDate: milestone.targetDate,
});

function logAndRespondWithServerError(res, error) {
  console.error("Milestone API request failed.", error);
  return res.status(500).json({ error: "An unexpected error occurred." });
}

async function lockMilestone(tx, milestoneId, thesisProjectId) {
  const rows = await tx.$queryRawUnsafe(
    "SELECT id, targetDate, thesisProjectId FROM `Milestone` WHERE id = ? AND thesisProjectId = ? FOR UPDATE",
    milestoneId,
    thesisProjectId,
  );
  return rows[0] || null;
}

function createMilestonesRouter(prismaClient) {
  const router = express.Router();
  const getPrismaClient = () => prismaClient || require("../db");
  router.use(requireAuth);

  router.post("/", async (req, res) => {
    try {
      const prisma = getPrismaClient();
      const input = getMilestoneInput(req.body);
      if (Object.keys(input.errors).length) {
        return res.status(400).json({ errors: input.errors });
      }

      const project = await prisma.thesisProject.findUnique({
        where: { userId: getUserId(req) },
        select: { id: true, finalDeadline: true },
      });
      if (!project) {
        return res.status(400).json({
          error: "Set a thesis final deadline before adding milestones.",
        });
      }
      if (input.targetDate > project.finalDeadline) {
        return res.status(400).json({
          errors: { targetDate: "Target date must be on or before the final deadline." },
        });
      }

      const milestone = await prisma.milestone.create({
        data: {
          thesisProjectId: project.id,
          name: input.name,
          targetDate: input.targetDate,
        },
      });
      res.status(201).json(toClientMilestone(milestone));
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  router.patch("/:id/tasks/completion", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
      if (typeof body.completed !== "boolean") {
        return res.status(400).json({
          errors: { completed: "Completion status must be true or false." },
        });
      }

      const prisma = getPrismaClient();
      const project = await prisma.thesisProject.findUnique({
        where: { userId: getUserId(req) },
        select: { id: true },
      });
      if (!project) {
        return res.status(404).json({ error: "Milestone not found." });
      }

      const result = await prisma.$transaction(async (tx) => {
        const milestone = await lockMilestone(tx, req.params.id, project.id);
        if (!milestone) {
          return { status: "not-found" };
        }

        const taskWhere = {
          milestoneId: milestone.id,
          milestone: {
            is: {
              thesisProject: {
                is: { userId: getUserId(req) },
              },
            },
          },
        };
        await tx.task.updateMany({
          where: taskWhere,
          data: { completed: body.completed },
        });
        const tasks = await tx.task.findMany({
          where: taskWhere,
          select: {
            id: true,
            name: true,
            dueDate: true,
            completed: true,
            milestoneId: true,
          },
          orderBy: [{ dueDate: "asc" }, { id: "asc" }],
        });

        return { status: "updated", tasks };
      });

      if (result.status === "not-found") {
        return res.status(404).json({ error: "Milestone not found." });
      }
      res.json(result.tasks);
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  router.put("/:id", async (req, res) => {
    try {
      const prisma = getPrismaClient();
      const project = await prisma.thesisProject.findUnique({
        where: { userId: getUserId(req) },
        select: { id: true, finalDeadline: true },
      });
      if (!project) {
        return res.status(404).json({ error: "Milestone not found." });
      }

      const existing = await prisma.milestone.findFirst({
        where: { id: req.params.id, thesisProjectId: project.id },
        select: { id: true },
      });
      if (!existing) {
        return res.status(404).json({ error: "Milestone not found." });
      }

      const input = getMilestoneInput(req.body);
      if (Object.keys(input.errors).length) {
        return res.status(400).json({ errors: input.errors });
      }
      if (input.targetDate > project.finalDeadline) {
        return res.status(400).json({
          errors: { targetDate: "Target date must be on or before the final deadline." },
        });
      }

      const result = await prisma.$transaction(async (tx) => {
        const current = await lockMilestone(tx, req.params.id, project.id);
        if (!current) {
          return { status: "not-found" };
        }

        const conflicts = await tx.$queryRawUnsafe(
          "SELECT name, dueDate FROM `Task` WHERE milestoneId = ? AND dueDate > ? ORDER BY dueDate ASC, name ASC FOR UPDATE",
          current.id,
          input.targetDate,
        );
        if (conflicts.length) {
          return { status: "conflict", conflicts };
        }

        const update = await tx.milestone.updateMany({
          where: { id: current.id, thesisProjectId: project.id },
          data: { name: input.name, targetDate: input.targetDate },
        });
        if (!update.count) {
          return { status: "not-found" };
        }

        const updatedMilestone = await tx.milestone.findFirst({
          where: { id: current.id, thesisProjectId: project.id },
        });
        return updatedMilestone
          ? { status: "updated", milestone: updatedMilestone }
          : { status: "not-found" };
      });
      if (result.status === "not-found") {
        return res.status(404).json({ error: "Milestone not found." });
      }
      if (result.status === "conflict") {
        return res.status(400).json({
          error: "Target date cannot be earlier than any associated task due date.",
          conflicts: result.conflicts,
        });
      }
      res.json(toClientMilestone(result.milestone));
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  router.delete("/:id", async (req, res) => {
    try {
      const prisma = getPrismaClient();
      const project = await prisma.thesisProject.findUnique({
        where: { userId: getUserId(req) },
        select: { id: true },
      });
      if (!project) {
        return res.status(404).json({ error: "Milestone not found." });
      }

      const result = await prisma.milestone.deleteMany({
        where: { id: req.params.id, thesisProjectId: project.id },
      });
      if (!result.count) {
        return res.status(404).json({ error: "Milestone not found." });
      }
      res.status(204).end();
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  return router;
}

const router = createMilestonesRouter();
router.createMilestonesRouter = createMilestonesRouter;

module.exports = router;

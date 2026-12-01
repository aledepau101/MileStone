"use strict";

const express = require("express");
const { isValidDateKey } = require("../../js/planner-logic");
const requireAuth = require("../middleware/requireAuth");

const getUserId = (req) => req.user.id;

function getTaskInput(body) {
  const source = body && typeof body === "object" && !Array.isArray(body)
    ? body
    : {};
  const name = typeof source.name === "string" ? source.name.trim() : "";
  const dueDate = source.dueDate;
  const milestoneId = typeof source.milestoneId === "string"
    ? source.milestoneId.trim()
    : "";
  const errors = {};

  if (!name) {
    errors.name = "Task name is required.";
  } else if (Array.from(name).length > 200) {
    errors.name = "Task name must be 200 characters or fewer.";
  }

  if (!isValidDateKey(dueDate)) {
    errors.dueDate = "Enter a valid due date.";
  }

  if (!milestoneId) {
    errors.milestoneId = "Choose a milestone.";
  }

  return { name, dueDate, milestoneId, errors };
}

function taskOwnershipFilter(userId) {
  return {
    milestone: {
      is: {
        thesisProject: {
          is: { userId },
        },
      },
    },
  };
}

const taskInclude = {
  milestone: {
    select: { id: true, name: true, targetDate: true },
  },
};

async function lockMilestone(tx, milestoneId, thesisProjectId) {
  const rows = await tx.$queryRawUnsafe(
    "SELECT id, targetDate, thesisProjectId FROM `Milestone` WHERE id = ? AND thesisProjectId = ? FOR UPDATE",
    milestoneId,
    thesisProjectId,
  );
  return rows[0] || null;
}

const toClientTask = (task) => ({
  id: task.id,
  name: task.name,
  dueDate: task.dueDate,
  completed: task.completed,
  milestoneId: task.milestoneId,
  milestone: task.milestone,
});

function logAndRespondWithServerError(res, error) {
  console.error("Tasks API request failed.", error);
  return res.status(500).json({ error: "An unexpected error occurred." });
}

function createTasksRouter(prismaClient) {
  const router = express.Router();
  const getPrismaClient = () => prismaClient || require("../db");
  router.use(requireAuth);

  router.get("/", async (req, res) => {
    try {
      const tasks = await getPrismaClient().task.findMany({
        where: taskOwnershipFilter(getUserId(req)),
        include: taskInclude,
        orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      });

      res.json(tasks.map(toClientTask));
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  router.post("/", async (req, res) => {
    try {
      const input = getTaskInput(req.body);
      if (Object.keys(input.errors).length) {
        return res.status(400).json({ errors: input.errors });
      }

      const prisma = getPrismaClient();
      const milestoneWhere = {
        id: input.milestoneId,
        thesisProject: {
          is: { userId: getUserId(req) },
        },
      };
      const milestone = await prisma.milestone.findFirst({
        where: milestoneWhere,
        select: { id: true, targetDate: true, thesisProjectId: true },
      });

      if (!milestone) {
        return res.status(404).json({ error: "Milestone not found." });
      }

      if (input.dueDate > milestone.targetDate) {
        return res.status(400).json({
          errors: {
            dueDate: "Task due date must be on or before the milestone target date.",
          },
        });
      }

      const result = await prisma.$transaction(async (tx) => {
        const currentMilestone = await lockMilestone(
          tx,
          milestone.id,
          milestone.thesisProjectId
        );

        if (!currentMilestone) {
          return { status: "not-found" };
        }
        if (input.dueDate > currentMilestone.targetDate) {
          return { status: "invalid-date" };
        }

        return {
          status: "created",
          task: await tx.task.create({
            data: {
              name: input.name,
              dueDate: input.dueDate,
              milestoneId: currentMilestone.id,
            },
            include: taskInclude,
          }),
        };
      });

      if (result.status === "not-found") {
        return res.status(404).json({ error: "Milestone not found." });
      }
      if (result.status === "invalid-date") {
        return res.status(400).json({
          errors: {
            dueDate: "Task due date must be on or before the milestone target date.",
          },
        });
      }

      res.status(201).json(toClientTask(result.task));
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  router.patch("/:id", async (req, res) => {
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
      const where = {
        id: req.params.id,
        ...taskOwnershipFilter(getUserId(req)),
      };
      const result = await prisma.task.updateMany({
        where,
        data: { completed: body.completed },
      });

      if (!result.count) {
        return res.status(404).json({ error: "Task not found." });
      }

      const task = await prisma.task.findFirst({
        where,
        include: taskInclude,
      });

      if (!task) {
        return res.status(404).json({ error: "Task not found." });
      }

      res.json(toClientTask(task));
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  router.delete("/:id", async (req, res) => {
    try {
      const result = await getPrismaClient().task.deleteMany({
        where: {
          id: req.params.id,
          ...taskOwnershipFilter(getUserId(req)),
        },
      });
      if (!result.count) {
        return res.status(404).json({ error: "Task not found." });
      }
      res.status(204).end();
    } catch (error) {
      logAndRespondWithServerError(res, error);
    }
  });

  return router;
}

const router = createTasksRouter();
router.createTasksRouter = createTasksRouter;

module.exports = router;

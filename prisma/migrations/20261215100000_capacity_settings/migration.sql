-- Capacity page: a level per person, and one shared list of reserved activities (super admin).
-- Adds only: a nullable column, an enum and a new table with the default activity list. No existing row changes.

-- CreateEnum
CREATE TYPE "CapacityLevel" AS ENUM ('junior', 'senior', 'staff', 'engineeringManager');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "level" "CapacityLevel";

-- CreateTable
CREATE TABLE "CapacitySettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "reservedActivities" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CapacitySettings_pkey" PRIMARY KEY ("id")
);

-- Default reserved activities (generic; a super admin edits them in the app).
INSERT INTO "CapacitySettings" ("id", "reservedActivities", "updatedAt")
VALUES (1, '[
  {
    "id": "daily-standup",
    "name": "Daily standup",
    "group": "ceremony",
    "appliesTo": "all",
    "when": "dailyExceptPlanning",
    "notes": "15 min a day, no standup on planning day",
    "hours": {
      "junior": {
        "hours": 0.25,
        "per": "workingDay"
      },
      "senior": {
        "hours": 0.25,
        "per": "workingDay"
      },
      "staff": {
        "hours": 0.25,
        "per": "workingDay"
      },
      "engineeringManager": {
        "hours": 0.25,
        "per": "workingDay"
      }
    }
  },
  {
    "id": "sprint-grooming",
    "name": "Sprint grooming (Demo)",
    "group": "ceremony",
    "appliesTo": "all",
    "when": "lastDay",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 1,
        "per": "sprint"
      },
      "senior": {
        "hours": 1,
        "per": "sprint"
      },
      "staff": {
        "hours": 1,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 1,
        "per": "sprint"
      }
    }
  },
  {
    "id": "sprint-planning",
    "name": "Sprint planning",
    "group": "ceremony",
    "appliesTo": "all",
    "when": "planningDay",
    "notes": "Full planning day",
    "hours": {
      "junior": {
        "hours": 8,
        "per": "sprint"
      },
      "senior": {
        "hours": 8,
        "per": "sprint"
      },
      "staff": {
        "hours": 8,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 8,
        "per": "sprint"
      }
    }
  },
  {
    "id": "sprint-review",
    "name": "Sprint review",
    "group": "ceremony",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 1,
        "per": "sprint"
      },
      "senior": {
        "hours": 1,
        "per": "sprint"
      },
      "staff": {
        "hours": 1,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 1,
        "per": "sprint"
      }
    }
  },
  {
    "id": "sprint-retrospective",
    "name": "Sprint retrospective",
    "group": "ceremony",
    "appliesTo": "all",
    "when": "lastDay",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 1,
        "per": "sprint"
      },
      "senior": {
        "hours": 1,
        "per": "sprint"
      },
      "staff": {
        "hours": 1,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 1,
        "per": "sprint"
      }
    }
  },
  {
    "id": "code-review",
    "name": "Code review",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 2,
        "per": "sprint"
      },
      "senior": {
        "hours": 4,
        "per": "sprint"
      },
      "staff": {
        "hours": 5,
        "per": "sprint"
      },
      "engineeringManager": null
    }
  },
  {
    "id": "alignment",
    "name": "Alignment",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 2,
        "per": "sprint"
      },
      "senior": {
        "hours": 2,
        "per": "sprint"
      },
      "staff": {
        "hours": 2,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 2,
        "per": "sprint"
      }
    }
  },
  {
    "id": "design-review",
    "name": "Design review",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "Tech alignment",
    "hours": {
      "junior": {
        "hours": 1,
        "per": "sprint"
      },
      "senior": {
        "hours": 2,
        "per": "sprint"
      },
      "staff": {
        "hours": 2,
        "per": "sprint"
      },
      "engineeringManager": null
    }
  },
  {
    "id": "self-study",
    "name": "Self study",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 2,
        "per": "sprint"
      },
      "senior": {
        "hours": 2,
        "per": "sprint"
      },
      "staff": {
        "hours": 2,
        "per": "sprint"
      },
      "engineeringManager": null
    }
  },
  {
    "id": "one-to-one",
    "name": "1-1 meeting",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "45 min per sprint; EM: 45 min × each team member",
    "hours": {
      "junior": {
        "hours": 0.75,
        "per": "sprint"
      },
      "senior": {
        "hours": 0.75,
        "per": "sprint"
      },
      "staff": {
        "hours": 0.75,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 0.75,
        "per": "teamMember"
      }
    }
  },
  {
    "id": "break",
    "name": "Break",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 0.5,
        "per": "sprint"
      },
      "senior": {
        "hours": 0.5,
        "per": "sprint"
      },
      "staff": {
        "hours": 0.5,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 0.5,
        "per": "sprint"
      }
    }
  },
  {
    "id": "tech-support",
    "name": "Tech support",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 2,
        "per": "sprint"
      },
      "senior": {
        "hours": 2,
        "per": "sprint"
      },
      "staff": {
        "hours": 2,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 2,
        "per": "sprint"
      }
    }
  },
  {
    "id": "release-alignment",
    "name": "Release alignment",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "",
    "hours": {
      "junior": {
        "hours": 2,
        "per": "sprint"
      },
      "senior": {
        "hours": 2,
        "per": "sprint"
      },
      "staff": {
        "hours": 2,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 2,
        "per": "sprint"
      }
    }
  },
  {
    "id": "monitor-alignment",
    "name": "Monitor alignment",
    "group": "team",
    "appliesTo": "be",
    "when": "spread",
    "notes": "1 hour per sprint; backend Juniors and Seniors only",
    "hours": {
      "junior": {
        "hours": 1,
        "per": "sprint"
      },
      "senior": {
        "hours": 1,
        "per": "sprint"
      },
      "staff": {
        "hours": 0,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 0,
        "per": "sprint"
      }
    }
  },
  {
    "id": "em-daily-standup",
    "name": "EM daily standup",
    "group": "em",
    "appliesTo": "all",
    "when": "dailyExceptPlanning",
    "notes": "15 min a day, no standup on planning day",
    "hours": {
      "junior": {
        "hours": 0,
        "per": "sprint"
      },
      "senior": {
        "hours": 0,
        "per": "sprint"
      },
      "staff": {
        "hours": 0,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 0.25,
        "per": "workingDay"
      }
    }
  },
  {
    "id": "one-to-one-senior-em",
    "name": "1-1 with senior EMs",
    "group": "em",
    "appliesTo": "all",
    "when": "spread",
    "notes": "45 min per sprint",
    "hours": {
      "junior": {
        "hours": 0,
        "per": "sprint"
      },
      "senior": {
        "hours": 0,
        "per": "sprint"
      },
      "staff": {
        "hours": 0,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 0.75,
        "per": "sprint"
      }
    }
  },
  {
    "id": "handoff-meeting",
    "name": "Handoff meeting",
    "group": "em",
    "appliesTo": "all",
    "when": "spread",
    "notes": "1 hour per sprint",
    "hours": {
      "junior": {
        "hours": 0,
        "per": "sprint"
      },
      "senior": {
        "hours": 0,
        "per": "sprint"
      },
      "staff": {
        "hours": 0,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 1,
        "per": "sprint"
      }
    }
  },
  {
    "id": "squad-retrospectives",
    "name": "Retrospective for each squad",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "30 min per sprint",
    "hours": {
      "junior": {
        "hours": 0.5,
        "per": "sprint"
      },
      "senior": {
        "hours": 0.5,
        "per": "sprint"
      },
      "staff": {
        "hours": 0.5,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 0.5,
        "per": "sprint"
      }
    }
  },
  {
    "id": "refinement",
    "name": "Refinement (sprint alignment)",
    "group": "team",
    "appliesTo": "all",
    "when": "spread",
    "notes": "1 hour per sprint",
    "hours": {
      "junior": {
        "hours": 0,
        "per": "sprint"
      },
      "senior": {
        "hours": 1,
        "per": "sprint"
      },
      "staff": {
        "hours": 1,
        "per": "sprint"
      },
      "engineeringManager": {
        "hours": 1,
        "per": "sprint"
      }
    }
  }
]'::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

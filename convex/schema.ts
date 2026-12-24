import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  historicalAttendance,
  historicalHours,
  lesson,
  slot,
  student,
  teacher,
} from "./cdfValidators";

const cdfRow = { position: v.number(), changedRevision: v.optional(v.number()) };

export default defineSchema({
  cdfStudents: defineTable({ ...cdfRow, value: student })
    .index("by_position", ["position"])
    .index("by_person_id", ["value.id"])
    .index("by_changed_revision", ["changedRevision"]),
  cdfTeachers: defineTable({ ...cdfRow, value: teacher })
    .index("by_position", ["position"])
    .index("by_person_id", ["value.id"])
    .index("by_changed_revision", ["changedRevision"]),
  cdfTeacherAssignments: defineTable({
    teacherId: v.string(),
    normalizedEmail: v.string(),
  })
    .index("by_teacherId", ["teacherId"])
    .index("by_normalizedEmail", ["normalizedEmail"]),
  cdfPushSubscriptions: defineTable({
    email: v.string(),
    endpoint: v.string(),
    keys: v.object({ auth: v.string(), p256dh: v.string() }),
    lastReminderDate: v.optional(v.string()),
  }).index("by_email_endpoint", ["email", "endpoint"]),
  cdfTimetable: defineTable({ ...cdfRow, value: slot })
    .index("by_position", ["position"])
    .index("by_day_position", ["value.day", "position"])
    .index("by_changed_revision", ["changedRevision"]),
  cdfLessons: defineTable({ ...cdfRow, value: lesson })
    .index("by_position", ["position"])
    .index("by_date_position", ["value.date", "position"])
    .index("by_changed_revision", ["changedRevision"]),
  cdfHistoricalHours: defineTable({ ...cdfRow, value: historicalHours })
    .index("by_position", ["position"])
    .index("by_date_position", ["value.date", "position"])
    .index("by_changed_revision", ["changedRevision"]),
  cdfHistoricalAttendance: defineTable({ position: v.number(), value: historicalAttendance })
    .index("by_position", ["position"]),
  cdfState: defineTable({
    revision: v.number(),
    deltaBaseRevision: v.optional(v.number()),
  }),
  cdfAudit: defineTable({
    revision: v.number(),
    actor: v.string(),
    kind: v.string(),
    targets: v.array(v.string()),
    at: v.number(),
    date: v.string(),
  }).index("by_revision", ["revision"]),

  // Allowlist of authorized crew emails
  crewEmails: defineTable({
    email: v.string(), // original email
    normalizedEmail: v.string(), // lowercased + trimmed
    createdAt: v.number(),
    cdfEditor: v.optional(v.boolean()),
  }).index("by_normalizedEmail", ["normalizedEmail"]),

  // User profiles (only created after successful allowlist check)
  users: defineTable({
    email: v.string(),
    normalizedEmail: v.string(),
    name: v.string(),
    imageUrl: v.optional(v.string()),
    createdAt: v.number(),
    lastSeenAt: v.number(),
  }).index("by_normalizedEmail", ["normalizedEmail"]),

  // Locations for inventory grouping
  locations: defineTable({
    name: v.string(),
    createdAt: v.number(),
    isActive: v.boolean(),
  }).index("by_name", ["name"]),

  // Inventory items
  inventory: defineTable({
    name: v.string(), // can be empty
    qty: v.number(), // integer, default 1
    locationId: v.optional(v.id("locations")), // null = "No location"
    isActive: v.boolean(),
    updatedAt: v.number(),
    updatedByUserId: v.id("users"),
    remarks: v.optional(v.string()),
    updatedByEmail: v.string(), // denormalized
  })
    .index("by_isActive", ["isActive"])
    .index("by_isActive_locationId", ["isActive", "locationId"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["isActive", "locationId"],
    }),

  // Per-user location ordering preferences
  locationOrders: defineTable({
    userId: v.id("users"),
    locationId: v.id("locations"),
    order: v.number(), // integer
    updatedAt: v.number(),
  })
    .index("by_userId_locationId", ["userId", "locationId"])
    .index("by_userId", ["userId"]),

  // Notice board posts
  notices: defineTable({
    content: v.string(), // non-empty after trim
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
    createdByUserId: v.id("users"),
    createdByEmail: v.string(), // denormalized
  })
    .index("by_isActive_createdAt", ["isActive", "createdAt"])
    .index("by_createdByUserId", ["createdByUserId"])
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["isActive"],
    }),

  // Daily Bible verse (single record, overwritten daily)
  dailyVerse: defineTable({
    date: v.string(), // YYYY-MM-DD format
    text: v.string(), // verse text in Chinese
    reference: v.string(), // e.g. "約翰福音 3:16"
    updatedAt: v.number(),
  }).index("by_date", ["date"]),

  // Task board / todo list
  todos: defineTable({
    name: v.string(),
    status: v.union(
      v.literal("NOT_STARTED"),
      v.literal("IN_PROGRESS"),
      v.literal("REVIEW"),
      v.literal("DONE")
    ),
    remarks: v.optional(v.string()),
    photoId: v.optional(v.id("_storage")), // single attached photo
    reminderDate: v.optional(v.number()), // end-of-day timestamp
    priority: v.optional(
      v.union(
        v.literal("CRITICAL"),
        v.literal("URGENT"),
        v.literal("MEDIUM_URGENT"),
        v.literal("LOW")
      )
    ),
    assigneeId: v.optional(v.id("users")),
    assigneeName: v.optional(v.string()), // denormalized for display
    assigneeImageUrl: v.optional(v.string()), // denormalized for display
    parentId: v.optional(v.id("todos")), // null = top-level task
    isActive: v.boolean(), // soft delete
    createdAt: v.number(),
    updatedAt: v.number(),
    createdByUserId: v.id("users"),
    createdByEmail: v.string(), // denormalized
  })
    .index("by_isActive_createdAt", ["isActive", "createdAt"])
    .index("by_isActive_parentId", ["isActive", "parentId"])
    .index("by_isActive_status", ["isActive", "status"])
    .index("by_isActive_assigneeId", ["isActive", "assigneeId"])
    .index("by_isActive_reminderDate", ["isActive", "reminderDate"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["isActive", "parentId"],
    }),
});

